// @ts-check
/**
 * Conector simulado «Archivos · Zoho WorkDrive» (PV-17).
 *
 * Carpeta de donde se leen los informes del sistema de facturación (solo lectura) y almacenamiento de
 * archivos del equipo (fotos de los reportes). Nada sale del navegador: el contenido queda en la
 * colección `archivos` (los blobs, en la persistencia local de quien sube).
 */
import { definirConector } from './base.js';

export default definirConector({
  id: 'archivos',
  operaciones: {
    /**
     * Guarda un archivo. Idempotente por `clave` del archivo si se da.
     * @param {{nombre:string, tipo:string, tamano?:number, clave?:string, referencia?:{coleccion:string, id:string}|null, blob?:any}} entrada
     */
    async subir(entrada, ctx) {
      if (!entrada?.nombre) ctx.fallar('estructura-invalida', 'El archivo no tiene nombre.');
      const { t } = ctx;
      const clave = entrada.clave ?? `equipo/${entrada.nombre}`;
      const previo = t.consultar('archivos', { filtro: (a) => a.clave === clave, limite: 1 })[0];
      const tamano = Number(entrada.tamano ?? entrada.blob?.size ?? 0) || 0;
      const doc = previo
        ? t.actualizar('archivos', previo.id, { estado: 'listo', tamano: tamano || previo.tamano })
        : t.insertar('archivos', { nombre: entrada.nombre, tipo: entrada.tipo || 'application/octet-stream', tamano, clave, estado: 'listo', carpeta: 'equipo', referencia: entrada.referencia ?? null });
      ctx.emitir('archivo.subido', { archivoId: doc.id, referencia: entrada.referencia ?? null });
      return { referencia: doc.id, datos: { archivoId: doc.id } };
    },
    /** @param {{archivoId:string}} entrada */
    async obtener(entrada, ctx) {
      const doc = ctx.t.obtener('archivos', entrada?.archivoId);
      if (!doc) ctx.fallar('archivo-faltante', 'El archivo no está en la carpeta.');
      return { referencia: doc.id, datos: { url: doc.clave, nombre: doc.nombre, tipo: doc.tipo } };
    },
  },
  alRecibir: {},
});
