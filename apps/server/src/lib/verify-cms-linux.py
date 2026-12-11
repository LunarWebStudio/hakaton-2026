#!/usr/bin/env python3
"""Detached CMS verification. stdin JSON -> verified signer's SHA-1 fingerprint.
Exit 1: rejected signature. Exit 2: unavailable verifier. No payload logging.
"""
import base64
import datetime
import hashlib
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path


def main():
    try:
        from asn1crypto import cms, pem, x509
    except ImportError:
        return 2
    try:
        raw = sys.stdin.buffer.read(2 * 1024 * 1024 + 1)
        if len(raw) > 2 * 1024 * 1024:
            return 1
        packet = json.loads(raw)
        content = base64.b64decode(packet["contentBase64"], validate=True)
        signature = base64.b64decode(packet["signature"], validate=True)
        if len(signature) > 1024 * 1024:
            return 1
        envelope = cms.ContentInfo.load(signature, strict=True)
        if envelope["content_type"].native != "signed_data":
            return 1
        signed = envelope["content"]
        if signed["encap_content_info"]["content"].native is not None or len(signed["signer_infos"]) != 1:
            return 1
    except Exception:
        return 1
    try:
        with tempfile.TemporaryDirectory(prefix="otpb-cms-") as directory:
            folder = Path(directory)
            data_file = folder / "content.bin"
            signature_file = folder / "signature.der"
            signer_file = folder / "signer.pem"
            data_file.write_bytes(content)
            signature_file.write_bytes(signature)
            openssl = os.environ.get("CMS_OPENSSL", "/usr/bin/openssl")
            result = subprocess.run([
                openssl, "cms", "-verify", "-binary", "-inform", "DER",
                "-in", str(signature_file), "-content", str(data_file),
                "-noverify", "-signer", str(signer_file), "-out", os.devnull,
            ], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=10, check=False)
            if result.returncode != 0:
                # Missing algorithm/provider is an operational failure, not a valid signature.
                errors = result.stderr.lower()
                return 2 if b"unsupported" in errors or b"unknown digest" in errors else 1
            certificate_pem = signer_file.read_bytes()
            if certificate_pem.count(b"-----BEGIN CERTIFICATE-----") != 1:
                return 1
            _, _, der = pem.unarmor(certificate_pem)
            certificate = x509.Certificate.load(der, strict=True)
            validity = certificate["tbs_certificate"]["validity"]
            now = datetime.datetime.now(datetime.timezone.utc)
            if not validity["not_before"].native <= now <= validity["not_after"].native:
                return 1
            # SHA-1 is the certificate identifier used by existing independent pins.
            sys.stdout.write(hashlib.sha1(der).hexdigest().upper())
            return 0
    except Exception:
        return 2


if __name__ == "__main__":
    sys.exit(main())
