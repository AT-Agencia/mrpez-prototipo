# MR. PEZ · prototipo v2 y presentación

Segunda propuesta de la aplicación de clientes, conversaciones y mantenimientos de MR. PEZ, para mostrar al cliente.

- **Inicio:** https://mrpez-prototipo.pages.dev/
- **Presentación:** https://mrpez-prototipo.pages.dev/presentacion/ (pulsa P para la vista del presentador)
- **Prototipo:** https://mrpez-prototipo.pages.dev/prototipo/#/entrar

Es una propuesta del equipo y el cliente no la ha aprobado. Los datos son ficticios y las conexiones (mensajería, ventas, archivos) están simuladas: nada sale a ningún servicio real. El estado de la demo se guarda solo en el navegador; «Datos ficticios › Reiniciar datos» lo vuelve al inicio.

## Publicación

`sitio/` es lo que se publica. Cada push a `main` lo sube a Cloudflare Pages con
[`.github/workflows/publicar.yml`](.github/workflows/publicar.yml) (también se puede lanzar a mano desde Actions).
El repositorio necesita los secretos `CLOUDFLARE_API_TOKEN` y `CLOUDFLARE_ACCOUNT_ID`.

No se edita aquí: los originales están en `prototipo-v2/` y `presentacion-v2/` del repositorio de trabajo `mrpez`, y
`scripts/publicar_v2.py` los copia a este repositorio, sin herramientas, pruebas ni documentos internos.
