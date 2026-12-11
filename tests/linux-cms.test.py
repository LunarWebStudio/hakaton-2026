"""Run inside the Ubuntu image. Generates temporary keys; no user store changes."""
import base64
import datetime
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from asn1crypto import pem, x509

VERIFIER = Path(__file__).resolve().parents[1] / "apps/server/src/lib/verify-cms-linux.py"
OPENSSL = os.environ.get("CMS_OPENSSL", "/usr/bin/openssl")

class CmsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory(prefix="otpb-cms-test-")
        cls.folder = Path(cls.temporary.name)
        cls.content = "Редакция 2\nОзнакомлен\n".encode("utf-8")
        (cls.folder / "content").write_bytes(cls.content)
        cls.command("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "key.pem", "-out", "cert.pem", "-subj", "/CN=Test", "-days", "2")
        cls.command("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "other.key", "-out", "other.pem", "-subj", "/CN=Other", "-days", "2")

    @classmethod
    def tearDownClass(cls):
        cls.temporary.cleanup()

    @classmethod
    def command(cls, *args):
        return subprocess.run([OPENSSL, *args], cwd=cls.folder, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=15)

    def sign(self, *args, cert="cert.pem", key="key.pem"):
        self.command("cms", "-sign", "-binary", "-in", "content", "-signer", cert, "-inkey", key, "-outform", "DER", "-out", "signature", *args)
        return (self.folder / "signature").read_bytes()

    def verify(self, signature, content=None):
        packet = {"contentBase64": base64.b64encode(self.content if content is None else content).decode(), "signature": base64.b64encode(signature).decode()}
        return subprocess.run([sys.executable, str(VERIFIER)], input=json.dumps(packet).encode(), stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=15)

    def fingerprint(self, name):
        return hashlib.sha1(pem.unarmor((self.folder / name).read_bytes())[2]).hexdigest().upper().encode()

    def test_valid(self):
        result = self.verify(self.sign())
        self.assertEqual(result.returncode, 0)
        self.assertEqual(result.stdout, self.fingerprint("cert.pem"))

    def test_changed_content(self):
        self.assertEqual(self.verify(self.sign(), b"changed").returncode, 1)

    def test_attached(self):
        self.assertEqual(self.verify(self.sign("-nodetach")).returncode, 1)

    def test_multiple_signers(self):
        self.assertEqual(self.verify(self.sign("-signer", "other.pem", "-inkey", "other.key")).returncode, 1)

    def test_no_signer_certificate(self):
        self.assertEqual(self.verify(self.sign("-nocerts")).returncode, 1)

    def test_trailing_bytes(self):
        self.assertEqual(self.verify(self.sign() + b"trailing").returncode, 1)

    def test_invalid_der(self):
        self.assertEqual(self.verify(b"invalid").returncode, 1)

    def test_expired_and_future(self):
        for start_days, end_days in [(-4, -2), (2, 4)]:
            der = pem.unarmor((self.folder / "cert.pem").read_bytes())[2]
            cert = x509.Certificate.load(der)
            now = datetime.datetime.now(datetime.timezone.utc)
            validity = cert["tbs_certificate"]["validity"]
            validity["not_before"] = x509.Time({"utc_time": now + datetime.timedelta(days=start_days)})
            validity["not_after"] = x509.Time({"utc_time": now + datetime.timedelta(days=end_days)})
            (self.folder / "dated.pem").write_bytes(pem.armor("CERTIFICATE", cert.dump()))
            self.assertEqual(self.verify(self.sign(cert="dated.pem")).returncode, 1)

    def test_gost2012(self):
        self.command("genpkey", "-algorithm", "gost2012_256", "-pkeyopt", "paramset:A", "-out", "gost.key")
        self.command("req", "-new", "-x509", "-key", "gost.key", "-md_gost12_256", "-out", "gost.pem", "-subj", "/CN=GOST-Test", "-days", "2")
        result = self.verify(self.sign("-md", "md_gost12_256", cert="gost.pem", key="gost.key"))
        self.assertEqual(result.returncode, 0)
        self.assertEqual(result.stdout, self.fingerprint("gost.pem"))
        self.assertEqual(self.verify(self.sign("-md", "md_gost12_256", cert="gost.pem", key="gost.key"), b"changed").returncode, 1)

if __name__ == "__main__":
    unittest.main(verbosity=2)
