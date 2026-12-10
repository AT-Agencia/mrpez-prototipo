// @ts-check
// Carga de hojas de estilo por módulo. Dueño: coordinador (PV-00).
// Uso en una vista: usarEstilos(import.meta.url, './clientes.css');  (idempotente)
// index.html solo carga tokens, base, componentes y marco; cada módulo trae su CSS al cargarse.

const cargadas = new Map();

/**
 * @param {string} base  normalmente `import.meta.url`
 * @param {string} relativa
 * @returns {Promise<void>}
 */
export function usarEstilos(base, relativa) {
  const href = new URL(relativa, base).href;
  if (cargadas.has(href)) return cargadas.get(href);
  const promesa = new Promise((resolver, rechazar) => {
    const enlace = document.createElement('link');
    enlace.rel = 'stylesheet';
    enlace.href = href;
    enlace.onload = () => resolver();
    enlace.onerror = () => rechazar(new Error(`No se pudo cargar la hoja de estilos ${relativa}`));
    document.head.append(enlace);
  });
  cargadas.set(href, promesa);
  return promesa;
}
