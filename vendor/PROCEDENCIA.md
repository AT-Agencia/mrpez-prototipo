# Procedencia de `vendor/`

Descargado el 06/12/2026 por el coordinador (paquete PV-00) con autorización del responsable del proyecto. Método: `npm pack --ignore-scripts <paquete>` desde el registro oficial (`https://registry.npmjs.org`), en un directorio temporal; no se ejecutó ningún script de instalación. Solo se copiaron los archivos ESM necesarios y la licencia, **sin modificarlos**. No se copiaron los mapas de fuente (`*.map`): el comentario `sourceMappingURL` de los archivos solo se usa si se abren las herramientas del navegador.

Solo el coordinador cambia esta carpeta. Ningún archivo de aquí se carga desde internet: el import map de `index.html` apunta a estas rutas.

## Paquetes

| Carpeta | Paquete npm | Versión | Licencia | SHA-256 del tarball (`npm pack`) |
|---|---|---|---|---|
| `preact@11.3.0/` | `preact` | 11.3.0 | MIT | `71d9220b2cab59f8c3a67dda7eca0329206a16b417cd50a1a06974a32bd09a71` |
| `htm@3.1.1/` | `htm` | 3.1.1 | Apache-2.0 | `2425b9bee11409177bcabc7f32e319926fc6690c1701c0b257c88bdff2d5ba90` |
| `signals@2.11.4/` | `@preact/signals` | 2.11.4 | MIT | `66ea8221dd8aaa0da2365d49c3f116b071d56cfb63b2e16c072c6b4e08a928b7` |
| `signals-core@1.14.5/` | `@preact/signals-core` | 1.14.5 | MIT | `94c421ac996214c94f532fb4c43d8ede048a16df0cd9538ffb965174dbe8daba` |
| `montserrat@5.3.1/` | `@fontsource-variable/montserrat` | 5.3.1 | OFL-1.1 | `26fc5200f178fa6f503e45b0594d4d909a3159ad814115130b62ae65a13c6435` |
| `lucide@1.88.0/` | `lucide-static` | 1.88.0 | ISC | `991739186ad4cd2835a27e90c0f117b61f18c81eac522e789dade10eaf8c373c` |

Nota: el análisis 09 suponía las tres bibliotecas con licencia MIT; `htm` se publica con **Apache-2.0**, que también permite copiarla y redistribuirla conservando su `LICENSE`.

## Archivos copiados y su SHA-256

| Archivo | Origen dentro del paquete | SHA-256 |
|---|---|---|
| `preact@11.3.0/preact.mjs` | `dist/preact.mjs` | `948b322c19f2fe6f0e9a8ba7f893fe5336666f2c731809f108dcefe4f8b84911` |
| `preact@11.3.0/hooks.mjs` | `hooks/dist/hooks.mjs` | `b1db41409d81e5217de2ad204c9cbedb9f2c9d25e98938b08cfa43c75966a354` |
| `preact@11.3.0/LICENSE` | `LICENSE` | `1fe6958409c8c257a70c587a18b6f7f412b179b456630790d30b2ec9a8e4b7d4` |
| `htm@3.1.1/htm.mjs` | `dist/htm.mjs` | `ab33dd3f38059b9be4d5f5350128eefb2356639c4e0bbe9d9e8b3ba75847e9e4` |
| `htm@3.1.1/LICENSE` | `LICENSE` | `740725f7252e750af735d0028cc534970772f513331e9f68150fede8fb3ce00f` |
| `signals@2.11.4/signals.mjs` | `dist/signals.mjs` | `ba8177597f45acaca4d05dcf3966b527d0a8264cfa2b0a87ace92dff324217f8` |
| `signals@2.11.4/LICENSE` | `LICENSE` | `a11fc89e4c6b118854c7a667734a0b2e6bf2af5e45c6686de31adbccc8f3ae8d` |
| `signals-core@1.14.5/signals-core.mjs` | `dist/signals-core.mjs` | `0c80bc127d72ecb1496ef116ffddae75079829a3af01e7f417c8e5a6474c68b6` |
| `signals-core@1.14.5/LICENSE` | `LICENSE` | `a11fc89e4c6b118854c7a667734a0b2e6bf2af5e45c6686de31adbccc8f3ae8d` |
| `montserrat@5.3.1/files/montserrat-latin-wght-normal.woff2` | `files/` | `06b16db7a969135d48d38c49183be7fb88d4452e2a3011957c7851941f4e4879` |
| `montserrat@5.3.1/files/montserrat-latin-ext-wght-normal.woff2` | `files/` | `54d9a78b7ff60b689ad9f3017ffac8547b5d871afec733f6c1c3ae36577ee504` |
| `montserrat@5.3.1/LICENSE` | `LICENSE` | `f429f739351287574c0c3175a9222bb3e49c7cad3f568a04f2c08d74c107724e` |
| `lucide@1.88.0/LICENSE` | `LICENSE` | `b495047bd93a9b06913511076f504daba17d5bbeb3e0650f3bb53a4220329c57` |
| `lucide@1.88.0/iconos/*.svg` (269 iconos) | `icons/` | concatenación ordenada por nombre: `9b19d2bebd7eb681309e0289e8973b4f8701eff393541623f56a11f1c6b6aded` |

`montserrat@5.3.1/montserrat.css` **no** viene del paquete tal cual: contiene las dos reglas `@font-face` (latin y latin-ext, estilo normal, pesos 100–900) copiadas de `wght.css`, con las mismas rutas relativas.

## Iconos

Subconjunto de 269 iconos de `lucide-static` útiles para un CRM (navegación, mensajería, agenda, servicios, gráficos, conexiones, estados, acciones y dominio acuático: `fish`, `droplet`, `waves`, `thermometer`, `leaf`, `shell`…). Cada SVG conserva su comentario de licencia. PV-04 construye con ellos el sprite `<symbol>` en `ui/iconos.js`; los iconos de dominio que falten (pecera, filtro, planta de acuario) los dibuja PV-04 en el mismo estilo de trazo.
