/** Nombre visible de la plataforma. Se configura en Netlify con VITE_MARCA_NOMBRE y VITE_MARCA_SUBTITULO. */
export const MARCA = {
  nombre: import.meta.env.VITE_MARCA_NOMBRE || 'Mi Aseguradora',
  subtitulo: import.meta.env.VITE_MARCA_SUBTITULO || 'Portal de Gestión Técnica y Comercial',
};
document.title = `${MARCA.subtitulo} · ${MARCA.nombre}`;
