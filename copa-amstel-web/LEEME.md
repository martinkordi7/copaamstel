# Copa Amstel · Resultados y tabla

Web pública con el fixture, los resultados y la tabla de cada grupo. Con el **PIN de organizador** se cargan los resultados desde la misma página, y todos los que la tengan abierta ven el cambio en menos de 20 segundos.

## Qué hay en la carpeta

- `public/index.html`: la página que ven todos.
- `netlify/functions/data.mjs`: la parte que guarda y entrega los datos (usa Netlify Blobs, incluido gratis en Netlify).
- `netlify/lib/seed.mjs`: los 16 equipos, los 4 grupos y los 24 partidos con sus horarios. Es el punto de partida hasta que cargues el primer resultado.
- `netlify.toml` y `package.json`: la configuración para Netlify.

## Subirla a Netlify

**Importante:** arrastrar la carpeta a Netlify Drop **no sirve**. La página se ve, pero no guarda resultados, porque Drop no publica la parte del servidor. Usá una de estas dos formas.

### Opción A: con GitHub (la más fácil de mantener)

1. Creá un repositorio nuevo en GitHub y subí **todo el contenido** de esta carpeta (respetando las subcarpetas).
2. En Netlify: **Add new site → Import an existing project → GitHub** y elegí el repositorio. No hace falta tocar nada de la configuración de build: la toma de `netlify.toml`.
3. Antes del primer deploy, o después, andá a **Site configuration → Environment variables** y creá la variable `ADMIN_PIN` con el PIN que quieras (mejor una palabra o número largo, no `1234`).
4. Si la variable la creaste después del deploy, hacé **Deploys → Trigger deploy → Deploy site** para que la tome.

### Opción B: con la terminal (Netlify CLI)

```
npm install
npm install -g netlify-cli
netlify login
netlify init          # crea el sitio la primera vez
netlify env:set ADMIN_PIN "tu-pin"
netlify deploy --prod
```

## Cómo se usa

- **Público:** pestañas Tabla y Fixture y resultados. No hace falta cuenta.
- **Organizador:** botón **Modo organizador**, ingresás el PIN y aparecen:
  - en cada partido, los casilleros para cargar el resultado y la hora, con **Guardar** y **Borrar resultado**;
  - la pestaña **Equipos**, para cambiar nombres, grupo y el link del escudo;
  - la pestaña **Ajustes**, para el título, el día de juego, la lista de campeones (arriba de la tabla aparece "Campeones": por ahora Kpuzzi, 1ª edición), cuántos clasifican por grupo (se marcan en dorado), la copia de seguridad y el reinicio.
- La tabla se calcula sola: victoria 3, empate 1. El desempate es por diferencia de gol, goles a favor y después el resultado entre esos dos equipos.

## Escudos

Por ahora cada equipo muestra sus iniciales. Para poner el escudo, pegá en Equipos el link de la imagen (tiene que empezar con `https://`). Otra opción es guardar las imágenes en `public/escudos/` y poner el link completo del sitio, por ejemplo `https://tu-sitio.netlify.app/escudos/bebesiktas.png`.

## Si algo sale mal

- **"Falta configurar la variable ADMIN_PIN":** falta el paso 3 de la opción A.
- **"PIN incorrecto":** revisá la variable en Netlify. Si la cambiaste, volvé a hacer el deploy.
- Antes de cambios grandes, bajá una copia desde Ajustes. Con **Restaurar desde archivo** volvés a como estaba.
