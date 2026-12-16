# LinkedIn Autopilot para Claude Code

**Tu redactor, diseñador y programador de LinkedIn, dentro de Claude Code.** Escribe con tu voz, puntúa cada borrador según lo que premia el algoritmo de LinkedIn, diseña carruseles, elige las mejores horas y publica en tu perfil personal con la API oficial. Es gratis, no usa servicios de terceros, no tiene dependencias y tus datos se quedan en tu ordenador.

> Proyecto no oficial. Sin relación con LinkedIn Corporation.

<p align="center"><img src="docs/carousels.png" width="560" alt="Carruseles generados por el plugin en tres temas"></p>

## Por qué consigue alcance

- 🎯 **Puntúa cada borrador de 0 a 100.** Revisa el gancho (menos de 140 caracteres, concreto, sin "Hoy quiero compartir…"), la longitud, los enlaces (restan alcance), los hashtags (0-3), los cebos de interacción, las frases que suenan a IA y la pregunta final. Claude reescribe hasta llegar al menos a 85.
- 🗣️ **Escribe como tú.** Importa tus posts antiguos desde la exportación de datos de LinkedIn y Claude imita tu vocabulario, tu ritmo y tu tono.
- 🖼️ **Diseñador de carruseles integrado.** Genera PDF de 1080×1350, el formato con más tiempo de lectura. Tiene 5 temas o tus colores, sin Canva.
- ⏰ **Programación inteligente.** Elige las mejores horas en tu zona horaria, deja al menos 18 h entre posts y aprende de tus números qué días y horas te funcionan. Si el ordenador estuvo apagado, mueve el post atrasado al siguiente buen hueco en vez de publicarlo a las 3 de la mañana.
- 🔁 **Bloquea posts casi idénticos.**
- 📈 **Análisis automático**: `data/INSIGHTS.md` se reescribe solo con tus números reales: mejores y peores posts, temas que funcionan y que no, mejores días y horas, largo del texto, tendencia mensual y qué hacer ahora. El piloto lo sigue y cada semana te cuenta lo que aprendió.
- 🤖 **Piloto automático opcional.** Escribe y programa la semana por sí solo.

## Empieza en 3 pasos (unos 3 minutos)

**1. Instala el plugin** con un solo comando en tu terminal:

```bash
claude plugin marketplace add samuelmora01/linkedin-autopilot && claude plugin install linkedin-autopilot@linkedin-autopilot
```

En la extensión de VS Code: escribe `/plugins`, en **Marketplaces** añade `samuelmora01/linkedin-autopilot` e instala **linkedin-autopilot** desde **Plugins**. Necesitas Node.js 18 o superior.

**2. Escribe `/linkedin-autopilot:linkedin`.** La primera vez conecta LinkedIn, aprende tu estilo y activa el piloto automático. Se abre una página que te lleva paso a paso, con un botón para cada pantalla de LinkedIn: creas la app gratis, activas 2 productos, pegas tu token (se comprueba al momento y nunca pasa por el chat) y rellenas tu perfil en 30 segundos.

**3. Listo.** Desde ahí los posts se escriben, se diseñan y se publican solos. ¿Quieres un post concreto? `/linkedin-autopilot:linkedin 5 comandos de Git que todo junior debería saber`. ¿Buscas empleo? `/linkedin-autopilot:jobs`.

El acceso de LinkedIn dura 60 días. Para renovarlo vuelves a hacer el paso 2, que lleva un minuto, y el plugin te avisa 7 días antes.

## Uso

Dos comandos; usa uno o los dos:

| Comando | Qué hace |
|---|---|
| `/linkedin-autopilot:linkedin` | **Publicaciones.** La primera vez: conecta LinkedIn, aprende tu estilo de tus posts anteriores y activa el piloto automático (se escribe, se diseña y se publica solo). Después: `… <idea>` escribe ese post, `… semana` planea la semana, `… reporte` muestra qué funciona, y un `.xlsx` de estadísticas le enseña tus números reales |
| `/linkedin-autopilot:jobs` | **Búsqueda de empleo.** La primera vez: tu hoja de vida, qué empleo quieres, el envío por correo y la búsqueda automática. Después: busca ya, `… estado` muestra lo enviado, `… <empresa> me llamó` registra respuestas y te ayuda a preparar la entrevista |

También puedes pedirlo con tus palabras, por ejemplo: *"convierte este artículo en un carrusel y prográmalo para el martes por la mañana"*.

## Piloto automático en la nube (sin tu ordenador)

`/linkedin-autopilot:linkedin` lo monta la primera vez y convierte un repositorio **privado** de GitHub en tu piloto automático:

- **GitHub Actions** (gratis) publica la cola cada 20 minutos. Por defecto nunca comenta en tus propios posts (tú respondes a la gente); activa `self_comments` en la configuración si quieres un primer comentario automático y otro de seguimiento ~2,5 h después.
- Una **tarea semanal de Claude** sigue `WEEKLY_WRITER.md`: lee tus lecciones y resultados, escribe la semana (con carruseles), revisa cada post (puntuación ≥ 85, sin duplicados, datos reales) y lo programa.
- Tu token solo vive en un **secreto** de GitHub. Si está a punto de caducar, el workflow falla y GitHub te avisa por correo con 7 días de margen.
- **Infografías de diseñador, gratis y sin configurar nada**: Claude diseña la imagen de cada post en HTML/CSS sobre el kit de diseño incluido (estilo oscuro neón, tipografías Anton, Permanent Marker, Inter y JetBrains Mono) y Chrome la dibuja como PNG vertical de 1080×1620, el formato de los mejores posts de los creadores tech. Cada palabra y comando sale exacto, una revisión automática detecta desbordes, emojis y espacios vacíos, y Claude mira cada imagen y la corrige antes de programarla. Sin cuentas, sin claves, sin costo. Pruébalo: `linkedin-autopilot render-html diseño.html`.
- **Arte con IA opcional**: si quieres ilustraciones hechas por un modelo de imagen, agrega un token gratis de Cloudflare Workers AI (`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`) o una clave de Gemini (`GEMINI_API_KEY`) como secretos; así también tienes los diseños `ai`, `poster` e `infographic` (revisados, con respaldo de texto exacto). Nada los necesita.
- **Gasta pocos tokens**: las herramientas del plugin ocupan ~4k tokens por conversación, el escritor semanal lee un resumen de ~3.5k tokens (`brief`) en lugar de todo el historial, y el análisis, la publicación y los envíos los hace GitHub sin Claude.
- **Estadísticas sin Excel (opcional)**: con el permiso gratuito `r_member_postAnalytics` de LinkedIn (Community Management API, se solicita) GitHub lee a diario las impresiones de cada post. `/linkedin-autopilot:linkedin estadísticas automáticas` te guía; el token va en el secreto `LINKEDIN_ANALYTICS_TOKEN`.
- **Aprende de los números reales de LinkedIn**: una vez al mes sube la exportación de estadísticas (`.xlsx`, Estadísticas → Contenido → Exportar) a `data/inbox/`. GitHub lo importa en minutos, lo archiva y reescribe `data/INSIGHTS.md` (qué funciona, qué no, mejor día y hora, qué hacer ahora). Si empiezas: importa también la copia de tus datos de LinkedIn (Configuración → Privacidad de datos → Obtener una copia → Publicaciones), que trae el texto y la hora de cada post, así se conocen los temas y las horas desde el primer día; el escritor semanal añade o quita lecciones con esa evidencia, reordena tus días y horas y te resume lo que aprendió.
- **Experimento de formato**: `data/experiment.json` alterna un carrusel PDF y una infografía de una sola imagen para las chuletas, y guarda la ganadora como lección.
- **Búsqueda de empleo (nuevo)**: `/linkedin-autopilot:jobs` busca ofertas reales que encajan con tu hoja de vida, escribe una carta específica para cada una (solo con lo que dice tu hoja de vida) y la envía por correo con tu hoja de vida adjunta: pocas por día, en horario laboral, nunca dos veces a la misma empresa. Las ofertas de portal quedan listas en `data/jobs/PENDIENTES.md` para que apliques en un minuto. El envío necesita dos secretos, `SMTP_USER` y `SMTP_PASSWORD` (en Gmail una [contraseña de aplicación](https://myaccount.google.com/apppasswords), nunca tu contraseña normal); `JOB_HUNTER.md` lo corre como tarea programada.
- Modo de aprobación en `profile.md`: `autopilot`, `veto` (salen salvo que los borres de `data/queue.json`) o `review`.

## Límites (de LinkedIn, no del plugin)

- Las apps gratuitas no pueden leer las estadísticas de un perfil personal, así que apuntas tú los números (`report` lo deja en un minuto).
- La API no permite programar publicaciones, por eso el plugin guarda una cola: la publica tu ordenador (encendido) o GitHub Actions (modo nube).
- Las apps gratuitas no pueden leer comentarios ni el feed, así que responder comentarios sigue siendo cosa tuya. Cada mes puedes exportar Estadísticas → Contenido y darle el `.xlsx` a `/linkedin-autopilot:linkedin` (o dejarlo en `data/inbox/` en modo nube).

## Licencia

MIT © samuelmora01
