# Pory · prueba en Atlas

Frontend de Pory empaquetado para el piloto de Atlas. Este repositorio no despliega por sí solo.

- Rama a registrar: `main`.
- Build: `Dockerfile` en la raíz, arquitectura `linux/arm64`.
- Un contenedor HTTP sin root en el puerto `3000`. La ruta de comprobación recomendada es `/healthz`; `/` también funciona con la configuración por defecto de Atlas.
- No requiere servicios, variables ni secretos de ejecución. Las preferencias se guardan en el navegador.
- El flujo central usa la configuración administrada de Woodpecker; el proyecto no incluye `.woodpecker.yaml` ni credenciales del NAS. Si el piloto está en `repository-test` con otro repositorio, se necesita seleccionar explícitamente Pory en el entorno de prueba antes de probarlo.

Para validar localmente el frontend: `npm ci` y `npm run build`. Para probar el contenedor ARM64 en una máquina con un motor compatible: `docker buildx build --platform linux/arm64 --load -t pory-prueba .`, `docker run --rm -p 127.0.0.1:3000:3000 pory-prueba` y consulta `http://127.0.0.1:3000/healthz`.
