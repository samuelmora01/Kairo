# LinkedIn Autopilot para Claude Code

**Tu redactor, diseñador y programador de LinkedIn, dentro de Claude Code.** Escribe con tu voz, puntúa cada borrador según lo que premia el algoritmo de LinkedIn, diseña carruseles, elige las mejores horas y publica en tu perfil personal con la API oficial. Es gratis, no usa servicios de terceros, no tiene dependencias y tus datos se quedan en tu ordenador.

> Proyecto no oficial. Sin relación con LinkedIn Corporation.

<p align="center"><img src="docs/carousels.png" width="560" alt="Carruseles generados por el plugin en tres temas"></p>

## Por qué consigue alcance

- 🎯 **Puntúa cada borrador de 0 a 100.** Revisa el gancho (menos de 140 caracteres, concreto, sin "Hoy quiero compartir…"), la longitud, los enlaces (van al primer comentario), los hashtags (0-3), los cebos de interacción, las frases que suenan a IA y la pregunta final. Claude reescribe hasta llegar al menos a 85.
- 🗣️ **Escribe como tú.** Importa tus posts antiguos desde la exportación de datos de LinkedIn y Claude imita tu vocabulario, tu ritmo y tu tono.
- 🖼️ **Diseñador de carruseles integrado.** Genera PDF de 1080×1350, el formato con más tiempo de lectura. Tiene 5 temas o tus colores, sin Canva.
- ⏰ **Programación inteligente.** Elige las mejores horas en tu zona horaria, deja al menos 18 h entre posts y aprende de tus números qué días y horas te funcionan. Si el ordenador estuvo apagado, mueve el post atrasado al siguiente buen hueco en vez de publicarlo a las 3 de la mañana.
- 🔁 **Bloquea posts casi idénticos.**
- 📈 **Aprende de tus resultados**, con un informe por formato, gancho, día, hora y tema.
- 🤖 **Piloto automático opcional.** Escribe y programa la semana por sí solo.

## Instalación

```bash
claude plugin marketplace add samuelmora01/linkedin-autopilot
```

```bash
claude plugin install linkedin-autopilot@linkedin-autopilot
```

Necesitas Node.js 18 o superior y Claude Code (terminal, app de escritorio o extensión de VS Code).

**Extensión de VS Code:** escribe `/plugins` en el cuadro de Claude. En la pestaña **Marketplaces** añade `samuelmora01/linkedin-autopilot` y después instala **linkedin-autopilot** desde la pestaña **Plugins**. El Client ID y el Secret se ponen con el engranaje **Configure options** del plugin, en lugar de `/plugin configure`. Todo lo demás (`/linkedin-autopilot:setup`, conectar, publicar, carruseles, publicación automática) funciona desde el chat.

## Configuración (una vez, unos 5 minutos)

Ejecuta `/linkedin-autopilot:setup` y Claude te guía paso a paso:

1. Crea una app gratis en <https://www.linkedin.com/developers/apps>. LinkedIn pide vincular una página de empresa; sirve cualquiera que administres.
2. En **Products**, añade **Share on LinkedIn** y **Sign In with LinkedIn using OpenID Connect**. Los dos se aprueban al instante.
3. En **Auth**, añade la URL de redirección `http://localhost:8765/callback`.
4. Ejecuta `/plugin configure linkedin-autopilot@linkedin-autopilot` (en VS Code: `/plugins` → engranaje **Configure options** del plugin) y pega el Client ID y el Client Secret. Se guardan en el almacén de credenciales de Claude Code, nunca en el chat. Después dile a Claude "conecta LinkedIn" y acepta en el navegador.
5. Opcional: importa tus posts antiguos para que Claude aprenda tu voz.
6. Activa la publicación automática (cron en macOS/Linux, Programador de tareas en Windows).

El acceso dura **60 días**. Después vuelves a conectar, que lleva un minuto, y el plugin te avisa 7 días antes.

## Uso

| Comando | Qué hace |
|---|---|
| `/linkedin-autopilot:post <idea>` | Un post con 2 ganchos a elegir, en el formato adecuado y puntuado; cuando lo apruebas, lo publica o lo programa |
| `/linkedin-autopilot:plan-week [n] [autopilot]` | Escribe la semana entera y la programa en las mejores horas |
| `/linkedin-autopilot:report` | Apunta tus números y te da 3 cambios concretos para la semana siguiente |
| `/linkedin-autopilot:train [posts, chat, notas, pack.json]` | Le enseña lo que te funciona *a ti*: guarda tus posts reales con sus números, tu voz y lecciones concretas que cumple en cada post nuevo. También carga un paquete de entrenamiento ya preparado (.json) |
| `/linkedin-autopilot:cloud` | Monta el piloto automático 24/7 en la nube (abajo) |
| `/linkedin-autopilot:setup` | Conectar, reconectar, importar tu voz y activar la publicación automática |

También puedes pedirlo con tus palabras, por ejemplo: *"convierte este artículo en un carrusel y prográmalo para el martes por la mañana"*.

## Piloto automático en la nube (sin tu ordenador)

`/linkedin-autopilot:cloud` convierte un repositorio **privado** de GitHub en tu piloto automático:

- **GitHub Actions** (gratis) publica la cola cada 20 minutos y, unas 2,5 h después de cada post, publica un **comentario de seguimiento** con un consejo extra para mantenerlo vivo.
- Una **tarea semanal de Claude** sigue `WEEKLY_WRITER.md`: lee tus lecciones y resultados, escribe la semana (con carruseles), revisa cada post (puntuación ≥ 85, sin duplicados, datos reales) y lo programa.
- Tu token solo vive en un **secreto** de GitHub. Si está a punto de caducar, el workflow falla y GitHub te avisa por correo con 7 días de margen.
- **Imágenes con IA que frenan el scroll**: con el secreto `GEMINI_API_KEY` (Google AI Studio, ~0,04 USD por imagen), GitHub Actions genera con Gemini el arte de cada post nuevo y el plugin dibuja encima el titular y los comandos exactos (pósters, infografías tipo chuleta, portadas de carrusel). Sin clave, los posts salen con los diseños simples.
- **Infografías completas con IA en tu estilo**: pon 1-3 de tus mejores diseños en `data/brand/` como ejemplos; el modelo de imagen dibuja infografías ricas y originales (pasos, tarjetas, versus, pósters), un modelo de visión revisa cada palabra y devuelve las faltas para corregirlas, y si alguna sobrevive el post usa el diseño de texto exacto. Nunca sale un titular con faltas.
- **Aprende de los números reales de LinkedIn**: una vez al mes sube la exportación de estadísticas (`.xlsx`, Estadísticas → Contenido → Exportar) a `data/inbox/`. La siguiente ejecución semanal importa las impresiones de cada post, añade y quita lecciones con esa evidencia y archiva el archivo.
- **Experimento de formato**: `data/experiment.json` alterna un carrusel PDF y una infografía de una sola imagen para las chuletas, y guarda la ganadora como lección.
- Modo de aprobación en `profile.md`: `autopilot`, `veto` (salen salvo que los borres de `data/queue.json`) o `review`.

## Límites (de LinkedIn, no del plugin)

- Las apps gratuitas no pueden leer las estadísticas de un perfil personal, así que apuntas tú los números (`report` lo deja en un minuto).
- La API no permite programar publicaciones, por eso el plugin guarda una cola: la publica tu ordenador (encendido) o GitHub Actions (modo nube).
- Las apps gratuitas no pueden leer comentarios ni el feed, así que responder comentarios sigue siendo cosa tuya. Cada mes puedes exportar Estadísticas → Contenido y darle el `.xlsx` a `/linkedin-autopilot:report` (o dejarlo en `data/inbox/` en modo nube).

## Licencia

MIT © samuelmora01
