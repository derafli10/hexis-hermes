// src/polyfills.ts
if (typeof globalThis.crypto === 'undefined') {
    (globalThis as any).crypto = {};
}

if (typeof globalThis.crypto.getRandomValues !== 'function') {
    (globalThis.crypto as any).getRandomValues = <T extends ArrayBufferView>(
        array: T,
    ): T => {
        const bytes = new Uint8Array(
            array.buffer,
            array.byteOffset,
            array.byteLength,
        );
        for (let i = 0; i < bytes.length; i++) {
            bytes[i] = Math.floor(Math.random() * 256);
        }
        return array;
    };
}