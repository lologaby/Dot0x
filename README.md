# Dot0x LLC

El sitio de Dot0x está en `site/`. Usa HTML, CSS y JavaScript estáticos.

## Publicar en Cloudflare Workers

Desde la raíz del repositorio:

```sh
npx wrangler@latest login
npx wrangler@latest deploy
```

Wrangler publica `site/` en el Worker `dot0x`. Para conectar `dot0x.com`, abre el
Worker en Cloudflare y selecciona **Settings → Domains & Routes → Add → Custom
Domain**.

Para publicar automáticamente desde GitHub, conecta la rama `main` en Workers
Builds y usa `npx wrangler@latest deploy` como comando de despliegue. Deja vacío
el comando de compilación.

GitHub Pages ejecuta `npm run build` para copiar `site/` a `dist/` y publica
el resultado con cada push a `main`.
