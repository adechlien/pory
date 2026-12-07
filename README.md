# Pory

Temporizador Pomodoro para organizar sesiones de enfoque y descansos. Las preferencias y tareas se guardan en el navegador; no necesita base de datos ni variables de entorno.

## Desarrollo

```sh
npm ci
npm run dev
```

Para compilar el sitio estático: `npm run build`. Vite genera la salida en `dist/`.

## Vercel

Importa el repositorio como proyecto Vite. Usa `npm run build` y `dist` como directorio de salida. No usa Docker.
