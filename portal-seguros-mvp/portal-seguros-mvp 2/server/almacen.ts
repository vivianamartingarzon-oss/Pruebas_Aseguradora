/**
 * Almacenamiento de adjuntos: Netlify Blobs en Netlify; carpeta local si se
 * define ADJUNTOS_DIR (desarrollo y pruebas sin contexto de Netlify).
 */
import { getStore } from '@netlify/blobs';

export interface Almacen {
  guardar(clave: string, datos: ArrayBuffer, tipoMime: string): Promise<void>;
  leer(clave: string): Promise<ArrayBuffer | null>;
}

export function almacen(): Almacen {
  const dir = process.env.ADJUNTOS_DIR;
  if (dir) {
    return {
      async guardar(clave, datos) {
        const fs = await import('node:fs/promises');
        const path = await import('node:path');
        const destino = path.join(dir, clave);
        await fs.mkdir(path.dirname(destino), { recursive: true });
        await fs.writeFile(destino, Buffer.from(datos));
      },
      async leer(clave) {
        const fs = await import('node:fs/promises');
        const path = await import('node:path');
        try {
          const b = await fs.readFile(path.join(dir, clave));
          return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
        } catch {
          return null;
        }
      },
    };
  }
  const store = getStore({ name: 'adjuntos', consistency: 'strong' });
  return {
    async guardar(clave, datos, tipoMime) {
      await store.set(clave, datos, { metadata: { tipoMime } });
    },
    async leer(clave) {
      return store.get(clave, { type: 'arrayBuffer' });
    },
  };
}
