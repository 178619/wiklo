(() => {

Wiklo.crypto = {}

Wiklo.crypto.btoa = (bytes) => {
    const view = bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes
    const CHUNK = 0x8000
    let s = ''
    for (let i = 0; i < view.length; i += CHUNK) s += String.fromCharCode.apply(null, view.subarray(i, i + CHUNK))
    return btoa(s)
}
Wiklo.crypto.atob = (b64) => {
    const s = atob(b64)
    const bytes = new Uint8Array(s.length)
    for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i)
    return bytes
}

Wiklo.crypto._kdf = 'pbkdf2-sha256'
Wiklo.crypto._algorithm = 'aes-gcm-256'
Wiklo.crypto._defaultIterations = 0x40000

Wiklo.crypto.deriveKey = async (password, saltBytes, iterations) => {
    const baseKey = await window.crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey'])
    return await window.crypto.subtle.deriveKey(
        { name: 'PBKDF2', salt: saltBytes, iterations, hash: 'SHA-256' },
        baseKey,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
    )
}

// "$<kdf>$<algorithm>$<iterations>$<saltB64>$<ivB64>"
Wiklo.crypto.parseEncrypted = (value) => {
    if (!value || typeof value != 'string') return null
    const parts = value.split('$')
    if (parts.length != 6 || parts[0] != '') return null
    const [, kdf, algorithm, iterationsStr, saltB64, ivB64] = parts
    if (kdf != Wiklo.crypto._kdf || algorithm != Wiklo.crypto._algorithm) return null
    const iterations = parseInt(iterationsStr, 10)
    if (!iterations || !saltB64 || !ivB64) return null
    try {
        return { kdf, algorithm, iterations, salt: Wiklo.crypto.atob(saltB64), iv: Wiklo.crypto.atob(ivB64) }
    } catch (e) {
        return null
    }
}

Wiklo.crypto.encrypt = async (plaintextBytes, password, iterations = Wiklo.crypto._defaultIterations) => {
    const salt = window.crypto.getRandomValues(new Uint8Array(16))
    const iv = window.crypto.getRandomValues(new Uint8Array(12))
    const key = await Wiklo.crypto.deriveKey(password, salt, iterations)
    const ciphertext = await window.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintextBytes)
    const encrypted = `$${Wiklo.crypto._kdf}$${Wiklo.crypto._algorithm}$${iterations}$${Wiklo.crypto.btoa(salt)}$${Wiklo.crypto.btoa(iv)}`
    return { ciphertext, encrypted }
}

Wiklo.crypto.decrypt = async (ciphertextBytes, password, encryptedField) => {
    const parsed = Wiklo.crypto.parseEncrypted(encryptedField)
    if (!parsed) throw new Error('Unsupported encryption format')
    const key = await Wiklo.crypto.deriveKey(password, parsed.salt, parsed.iterations)
    return await window.crypto.subtle.decrypt({ name: 'AES-GCM', iv: parsed.iv }, key, ciphertextBytes)
}

Wiklo._derivedKeyCache = {}

Wiklo.crypto.getKeyForPage = async (uuid, encryptedField, ciphertextBytes) => {
    if (Wiklo._derivedKeyCache[uuid]) {
        try {
            const plaintext = await window.crypto.subtle.decrypt(
                { name: 'AES-GCM', iv: Wiklo.crypto.parseEncrypted(encryptedField).iv },
                Wiklo._derivedKeyCache[uuid],
                ciphertextBytes
            )
            return { key: Wiklo._derivedKeyCache[uuid], plaintext }
        } catch (e) {
            delete Wiklo._derivedKeyCache[uuid]
        }
    }
    const parsed = Wiklo.crypto.parseEncrypted(encryptedField)
    if (!parsed) {
        Wiklo.alert('Unsupported encryption format for this page.', 'ERROR')
        return null
    }
    for (let attempt = 0; attempt < 5; attempt++) {
        const password = window.prompt('This page is encrypted. Enter the password:')
        if (password === null) return null
        try {
            const key = await Wiklo.crypto.deriveKey(password, parsed.salt, parsed.iterations)
            const plaintext = await window.crypto.subtle.decrypt({ name: 'AES-GCM', iv: parsed.iv }, key, ciphertextBytes)
            Wiklo._derivedKeyCache[uuid] = key
            return { key, plaintext }
        } catch (e) {
            Wiklo.alert('Incorrect password.', 'ERROR')
        }
    }
    return null
}

})()
