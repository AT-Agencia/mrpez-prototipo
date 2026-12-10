// @ts-check
/**
 * Fotos del reporte (PV-15): cámara o archivos del teléfono, reducidas en el dispositivo antes de
 * guardarlas, y la galería con las fotos recientes del teléfono de trabajo. Cada foto muestra si ya
 * subió o si sigue guardada en el teléfono.
 */
import { html } from '../../app/html.js';
import { useRef, useState } from 'preact/hooks';
import { signal } from '@preact/signals';
import { Boton, Dialogo, Icono, notificar } from '../../ui/index.js';

/** Fotos recientes de la galería del teléfono de trabajo (ilustraciones de demostración, no fotos reales). */
export const GALERIA = [
  { src: 'assets/ilustraciones/visitas/antes-agua-turbia.svg', nombre: 'Antes: agua turbia' },
  { src: 'assets/ilustraciones/visitas/antes-algas.svg', nombre: 'Antes: algas en el vidrio' },
  { src: 'assets/ilustraciones/visitas/antes-nivel-bajo.svg', nombre: 'Antes: nivel de agua bajo' },
  { src: 'assets/ilustraciones/visitas/despues-agua-clara.svg', nombre: 'Después: agua clara' },
  { src: 'assets/ilustraciones/visitas/despues-plantas-podadas.svg', nombre: 'Después: plantas podadas' },
];

/** Copias en memoria de la galería para verlas sin conexión. */
const copias = signal(/** @type {Record<string, string>} */ ({}));
let precargada = false;

/** Guarda en memoria la galería mientras hay conexión. */
export function precargarGaleria() {
  if (precargada || typeof fetch === 'undefined') return;
  precargada = true;
  for (const g of GALERIA) {
    fetch(g.src).then((r) => (r.ok ? r.blob() : null)).then((b) => (b ? leerComoUrl(b) : null)).then((url) => {
      if (url) copias.value = { ...copias.value, [g.src]: url };
    }).catch(() => { precargada = false; });
  }
}

/** URL para pintar una foto (la copia local si la hay). @param {string} src */
export const verFoto = (src) => copias.value[src] ?? src;

/** @param {Blob} blob @returns {Promise<string>} */
function leerComoUrl(blob) {
  return new Promise((resolver, rechazar) => {
    const lector = new FileReader();
    lector.onload = () => resolver(String(lector.result));
    lector.onerror = () => rechazar(lector.error);
    lector.readAsDataURL(blob);
  });
}

/**
 * Reduce la foto a 1024 px y JPEG para que quepa en el teléfono y suba rápido.
 * @param {File} archivo @returns {Promise<string>}
 */
export async function reducirFoto(archivo) {
  const MAX = 1024;
  try {
    const bitmap = await createImageBitmap(archivo);
    const escala = Math.min(1, MAX / Math.max(bitmap.width, bitmap.height));
    const lienzo = document.createElement('canvas');
    lienzo.width = Math.round(bitmap.width * escala);
    lienzo.height = Math.round(bitmap.height * escala);
    lienzo.getContext('2d')?.drawImage(bitmap, 0, 0, lienzo.width, lienzo.height);
    bitmap.close?.();
    return lienzo.toDataURL('image/jpeg', 0.72);
  } catch {
    return leerComoUrl(archivo);
  }
}

/**
 * Captura de fotos de un momento.
 * @param {{titulo: string, momento: 'antes'|'despues', fotos: {idLocal:string, src:string, archivoId?:string|null}[],
 *   alAgregar: (src: string) => void, alQuitar: (idLocal: string) => void, deshabilitado?: boolean}} p
 */
export function CapturaFoto({ titulo, momento, fotos, alAgregar, alQuitar, deshabilitado }) {
  const camara = useRef(/** @type {HTMLInputElement|null} */ (null));
  const archivos = useRef(/** @type {HTMLInputElement|null} */ (null));
  const [galeria, setGaleria] = useState(false);
  const [leyendo, setLeyendo] = useState(false);
  const usadas = new Set(fotos.map((f) => f.src));

  /** @param {Event} e */
  const alElegir = async (e) => {
    const input = /** @type {HTMLInputElement} */ (e.currentTarget);
    const lista = [...(input.files || [])].filter((f) => f.type.startsWith('image/'));
    input.value = '';
    if (!lista.length) return;
    setLeyendo(true);
    try {
      for (const f of lista.slice(0, 4)) alAgregar(await reducirFoto(f));
    } catch {
      notificar({ tono: 'error', texto: 'No se pudo leer la foto. Intenta tomarla otra vez.' });
    } finally {
      setLeyendo(false);
      setGaleria(false);
    }
  };

  return html`<div class="tec-fotos" data-momento=${momento}>
    ${fotos.length > 0 ? html`<ul class="tec-fotos__lista" aria-label=${titulo}>
      ${fotos.map((f, i) => html`<li key=${f.idLocal} class="tec-foto">
        <img src=${verFoto(f.src)} alt=${`${titulo}, foto ${i + 1}`} />
        <span class=${`tec-foto__estado${f.archivoId ? ' es-subida' : ''}`}>
          <${Icono} nombre=${f.archivoId ? 'cloud' : 'smartphone'} tamano=${16} />${f.archivoId ? 'Subida' : 'En el teléfono'}
        </span>
        ${!deshabilitado && html`<button type="button" class="tec-foto__quitar" aria-label=${`Quitar la foto ${i + 1}`} onClick=${() => alQuitar(f.idLocal)}>
          <${Icono} nombre="x" tamano=${16} />
        </button>`}
      </li>`)}
    </ul>` : html`<div class="tec-fotos__vacio">
      <${Icono} nombre="camera" tamano=${24} />
      <p>${momento === 'antes' ? 'Toma la foto antes de tocar el acuario: de frente y con todo el vidrio.' : 'Misma toma que la del antes, para que el cliente vea la diferencia.'}</p>
    </div>`}
    ${!deshabilitado && html`<div class="tec-fotos__acciones">
      <${Boton} variante=${fotos.length ? 'secundario' : 'principal'} tamano="lg" icono="camera" cargando=${leyendo} alPulsar=${() => camara.current?.click()}>
        ${fotos.length ? 'Tomar otra' : 'Tomar foto'}
      </${Boton}>
      <${Boton} tamano="lg" icono="images" alPulsar=${() => { precargarGaleria(); setGaleria(true); }}>Elegir de la galería</${Boton}>
      <input ref=${camara} class="tec-oculto" type="file" accept="image/*" capture="environment" tabindex="-1" aria-hidden="true" onChange=${alElegir} />
      <input ref=${archivos} class="tec-oculto" type="file" accept="image/*" multiple tabindex="-1" aria-hidden="true" onChange=${alElegir} />
    </div>`}
    <${Dialogo} abierto=${galeria} titulo="Galería" descripcion="Fotos recientes del teléfono" alCerrar=${() => setGaleria(false)}
      acciones=${[{ etiqueta: 'Cancelar', variante: 'discreto', alPulsar: () => setGaleria(false) }]}>
      <ul class="tec-galeria">
        ${GALERIA.map((g) => html`<li key=${g.src}>
          <button type="button" class="tec-galeria__foto" aria-label=${`Usar: ${g.nombre}`} disabled=${usadas.has(g.src)}
            onClick=${() => { alAgregar(g.src); setGaleria(false); }}>
            <img src=${verFoto(g.src)} alt="" />
            ${usadas.has(g.src) && html`<span class="tec-galeria__usada"><${Icono} nombre="check" tamano=${16} />Ya está</span>`}
          </button>
        </li>`)}
      </ul>
      <${Boton} variante="discreto" icono="folder-open" alPulsar=${() => archivos.current?.click()}>Ver todas las fotos del teléfono</${Boton}>
    </${Dialogo}>
  </div>`;
}
