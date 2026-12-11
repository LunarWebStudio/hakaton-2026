const sdkUrl =
	"https://www.cryptopro.ru/sites/default/files/products/cades/cadesplugin_api.js";

const findBySha1Thumbprint = 0;
const base64ToBinary = 1;
const cadesBes = 1;
const includeEndEntityCertificate = 2;

type PluginCertificate = {
	Thumbprint: PromiseLike<string>;
	SubjectName: PromiseLike<string>;
	ValidFromDate: PromiseLike<Date | string>;
	ValidToDate: PromiseLike<Date | string>;
	HasPrivateKey(): PromiseLike<boolean>;
};

type PluginCertificates = {
	Count: PromiseLike<number>;
	Item(index: number): PromiseLike<PluginCertificate>;
	Find(kind: number, value: string): PromiseLike<PluginCertificates>;
};

type PluginStore = {
	Open(location: number, name: string, mode: number): PromiseLike<void>;
	Close(): PromiseLike<void>;
	Certificates: PromiseLike<PluginCertificates>;
};

type PluginSigner = {
	propset_Certificate(certificate: PluginCertificate): PromiseLike<void>;
	propset_Options(options: number): PromiseLike<void>;
	propset_CheckCertificate(check: boolean): PromiseLike<void>;
};

type PluginSignedData = {
	propset_ContentEncoding(encoding: number): PromiseLike<void>;
	propset_Content(content: string): PromiseLike<void>;
	SignCades(
		signer: PluginSigner,
		type: number,
		detached: boolean,
	): PromiseLike<string>;
};

type PluginObjects = {
	"CAdESCOM.Store": PluginStore;
	"CAdESCOM.CPSigner": PluginSigner;
	"CAdESCOM.CadesSignedData": PluginSignedData;
};

type CryptoProPlugin = PromiseLike<void> & {
	CreateObjectAsync<Name extends keyof PluginObjects>(
		name: Name,
	): PromiseLike<PluginObjects[Name]>;
};

declare global {
	interface Window {
		cadesplugin?: CryptoProPlugin;
	}
}

export type SigningCertificate = {
	thumbprint: string;
	subject: string;
	validTo: string;
};

export class SigningCertificateUnavailable extends Error {}

let sdkLoading: Promise<void> | undefined;

function loadSdk() {
	if (window.cadesplugin) return Promise.resolve();
	if (sdkLoading) return sdkLoading;

	sdkLoading = new Promise<void>((resolve, reject) => {
		const script = document.createElement("script");
		script.src = sdkUrl;
		script.async = true;
		const fail = () => {
			window.clearTimeout(timeout);
			script.remove();
			reject(new Error("Не загрузился файл КриптоПро с сайта производителя."));
		};
		const timeout = window.setTimeout(fail, 8000);
		script.onerror = fail;
		script.onload = () => {
			if (!window.cadesplugin) {
				fail();
				return;
			}
			window.clearTimeout(timeout);
			resolve();
		};
		document.head.append(script);
	}).catch((error: unknown) => {
		sdkLoading = undefined;
		throw error;
	});

	return sdkLoading;
}

async function connectToPlugin(): Promise<{ plugin: CryptoProPlugin }> {
	if (typeof window === "undefined") {
		throw new Error("КриптоПро доступен в браузере.");
	}

	await loadSdk();
	const plugin = window.cadesplugin;
	let connectionTimeout: ReturnType<typeof setTimeout> | undefined;
	try {
		await Promise.race([
			plugin,
			new Promise<never>((_, reject) => {
				connectionTimeout = setTimeout(reject, 22000);
			}),
		]);
		if (!plugin || typeof plugin.CreateObjectAsync !== "function") {
			throw new Error();
		}
	} catch {
		throw new Error(
			"Браузер не подключился к КриптоПро. Проверьте расширение и обновите страницу.",
		);
	} finally {
		clearTimeout(connectionTimeout);
	}
	return { plugin };
}

/** Reads public metadata for currently valid certificates associated with a local key. */
export async function listSigningCertificates(): Promise<SigningCertificate[]> {
	const { plugin } = await connectToPlugin();
	const store = await openPersonalStore(plugin);
	try {
		const collection = await store.Certificates;
		const count = await collection.Count;
		const now = Date.now();
		const results: SigningCertificate[] = [];

		for (let index = 1; index <= count; index += 1) {
			const certificate = await collection.Item(index);
			const validTo = await signingValidity(certificate, now);
			if (!validTo) continue;

			results.push({
				thumbprint: (await certificate.Thumbprint)
					.replace(/\s/g, "")
					.toUpperCase(),
				subject: await certificate.SubjectName,
				validTo,
			});
		}

		return results;
	} catch {
		throw new Error("КриптоПро не смог прочитать список личных сертификатов.");
	} finally {
		await closePersonalStore(store);
	}
}

export async function signDocumentContent(
	content: string,
	thumbprint: string,
): Promise<string> {
	const { plugin } = await connectToPlugin();
	const store = await openPersonalStore(plugin);
	try {
		const certificates = await store.Certificates;
		const matching = await certificates.Find(findBySha1Thumbprint, thumbprint);
		if (!(await matching.Count)) {
			throw new SigningCertificateUnavailable(
				"Привязанный сертификат отсутствует в хранилище «Личное».",
			);
		}
		const certificate = await matching.Item(1);
		if (!(await signingValidity(certificate, Date.now()))) {
			throw new SigningCertificateUnavailable(
				"Проверьте срок сертификата и наличие закрытого ключа на этом ПК.",
			);
		}

		try {
			const signer = await plugin.CreateObjectAsync("CAdESCOM.CPSigner");
			await signer.propset_Certificate(certificate);
			await signer.propset_Options(includeEndEntityCertificate);
			// The demo verifies the pinned certificate and uses a test issuer.
			await signer.propset_CheckCertificate(false);
			const signedData = await plugin.CreateObjectAsync(
				"CAdESCOM.CadesSignedData",
			);
			await signedData.propset_ContentEncoding(base64ToBinary);
			const bytes = new TextEncoder().encode(content);
			let binary = "";
			for (const byte of bytes) binary += String.fromCharCode(byte);
			await signedData.propset_Content(btoa(binary));
			const signature = await signedData.SignCades(signer, cadesBes, true);
			return signature.replace(/\s/g, "");
		} catch {
			throw new Error(
				"КриптоПро не создал подпись. Разрешите подписание в окне плагина и повторите попытку.",
			);
		}
	} finally {
		await closePersonalStore(store);
	}
}

async function signingValidity(certificate: PluginCertificate, now: number) {
	const start = new Date(await certificate.ValidFromDate).getTime();
	const end = new Date(await certificate.ValidToDate).getTime();
	if (start <= now && now <= end && (await certificate.HasPrivateKey())) {
		return new Date(end).toISOString();
	}
	return null;
}

async function closePersonalStore(store: PluginStore) {
	try {
		await store.Close();
	} catch {
		// A cleanup failure does not invalidate the result of a completed operation.
	}
}

async function openPersonalStore(
	plugin: CryptoProPlugin,
): Promise<PluginStore> {
	try {
		const store = await plugin.CreateObjectAsync("CAdESCOM.Store");
		// CAPICOM_CURRENT_USER_STORE (2), CAPICOM_MY_STORE, read-only (0).
		await store.Open(2, "My", 0);
		return store;
	} catch {
		throw new Error("КриптоПро не смог открыть хранилище «Личное» в Windows.");
	}
}
