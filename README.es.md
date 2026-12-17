# Kairo — tu LinkedIn en piloto automático

**Un plugin de Claude Code para LinkedIn: publica como un profesional de tu oficio y encuentra empleo en LinkedIn.** Te dediques a lo que te dediques —desarrollo, aseo, arquitectura, enfermería, ventas, contabilidad, cocina, transporte— escribe con tu voz sobre tu propio trabajo, diseña la imagen de cada post en un estilo que encaja con tu oficio, publica en las mejores horas en tu perfil personal con la API oficial de LinkedIn y busca en LinkedIn Jobs ofertas de tu profesión, tu ciudad y tu modalidad, con una carta específica lista para cada una. Gratis, sin dependencias, y tus datos son tuyos.

> Proyecto no oficial. Sin relación con LinkedIn Corporation. Kairo se llamaba **linkedin-autopilot** hasta la v0.17: mira [Si venías de linkedin-autopilot](#si-venías-de-linkedin-autopilot).

<p align="center"><img src="docs/carousels.png" width="560" alt="Carruseles generados por el plugin en tres temas"></p>

## Hecho para tu oficio

Le dices tu profesión u oficio, sector, experiencia, ciudad, objetivo (marca personal, conseguir empleo o conseguir clientes) y la modalidad de trabajo que buscas. Con eso deriva tus pilares de contenido, tu tono, tu estilo visual y tu búsqueda en LinkedIn Jobs. Tres ejemplos:

| | 🏛️ Arquitecta | 🧽 Auxiliar de aseo | 💻 Desarrollador |
|---|---|---|---|
| **Publicaciones** | Antes y después de proyectos reales, el proceso de boceto a obra, materiales comparados por costo y mantenimiento | Trucos prácticos de limpieza y organización, productos que nunca se mezclan, cómo cumple siempre a tiempo, logros | Chuletas de comandos probados, herramientas comparadas, un bug real y su solución |
| **Datos que dan credibilidad** | m², plazos, presupuestos, normas por su nombre, fotos de la obra | Tiempos reales, espacios y clientes atendidos, fichas de seguridad, certificados | Comandos exactos, versiones, métricas del proyecto |
| **Estilo de diseño** | `elegant` (negro, marfil y dorado) o una foto real | `warm` (crema y terracota) o fotos de antes y después | `neon-tech` (neón oscuro, código) |
| **Búsqueda de empleo** | "Arquitecta" · Medellín, Colombia · híbrido | "Auxiliar de aseo, camarera de piso" · Cali · presencial | "Desarrollador full stack" · Colombia · remoto |

Enfermeras, vendedores, contadores, docentes, cocineros, técnicos y conductores también tienen sus propios pilares, datos y estilo (`kairo profile` muestra los tuyos). Todo dato de un post debe ser real y verificable: nada de cifras inventadas, y comandos solo si tu perfil es tech.

## Por qué consigue alcance

- 🎯 **Puntúa cada borrador de 0 a 100.** Revisa el gancho (menos de 140 caracteres, concreto, sin "Hoy quiero compartir…"), la longitud, los enlaces (restan alcance), los hashtags (0-3), los cebos de interacción, las frases que suenan a IA y la pregunta final. Claude reescribe hasta llegar al menos a 85.
- 🗣️ **Escribe como tú.** Importa tus posts antiguos desde la exportación de datos de LinkedIn y Claude imita tu vocabulario, tu ritmo y tu tono.
- 🖼️ **Diseñador integrado.** Imágenes verticales de 1080×1620 diseñadas en HTML y dibujadas por Chrome en cinco estilos —`clean-pro` (limpio y profesional), `warm` (cálido y cercano), `elegant` (elegante), `photo` (tu foto real del trabajo con el texto encima) y `neon-tech`— elegidos según tu oficio. Y carruseles PDF de 1080×1350, el formato con más tiempo de lectura. Sin Canva.
- ⏰ **Programación inteligente.** Elige las mejores horas en tu zona horaria, deja al menos 18 h entre posts y aprende de tus números qué días y horas te funcionan. Si el ordenador estuvo apagado, mueve el post atrasado al siguiente buen hueco en vez de publicarlo a las 3 de la mañana.
- 🔁 **Bloquea posts casi idénticos.**
- 📈 **Análisis automático**: `data/INSIGHTS.md` se reescribe solo con tus números reales: mejores y peores posts, temas que funcionan y que no, mejores días y horas, largo del texto, tendencia mensual y qué hacer ahora. El piloto lo sigue y cada semana te cuenta lo que aprendió.
- 🤖 **Piloto automático opcional.** Escribe y programa la semana por sí solo.

## Lo activas una vez y te olvidas

`/kairo:start activar` deja todo funcionando y verificado de una vez: tu perfil (desde tu hoja de vida o el PDF de LinkedIn), LinkedIn conectado, tu repositorio privado en la nube con sus secretos, el workflow y las tareas programadas, y un chequeo "todo verde". Desde ahí:

- **Publica solo** (en la nube el modo por defecto es autopilot; `review` y `veto` siguen disponibles, y si ya elegiste un modo se respeta).
- **Escribe sin pedirte ideas**: los temas salen de tu perfil, de tus resultados y lecciones y de novedades verificables de tu oficio. Si algún día quieres, deja una foto o una nota en `data/inbox/ideas/`: se usa y se archiva. Nadie te la pide.
- **Se repara solo**: los errores de red o de la API se reintentan con espera creciente, los posts atrasados pasan al siguiente buen hueco, un post que falla nunca detiene la cola y, si el token caduca, los posts esperan y salen al renovar.
- **Solo te escribe cuando hace falta**: un correo semanal opcional (con tu propio SMTP; se apaga con `weekly_email: false`) te cuenta qué se publicó y cómo le fue, qué sale la próxima semana y las ofertas encontradas; es informativo, no tienes que hacer nada. Las únicas alertas son las que te necesitan (token por caducar, un fallo que no pudo resolver), con los enlaces directos de renovación.
- **Tu perfil, optimizado una sola vez**: titular, "Acerca de" y texto de banner sugeridos para tu oficio en `data/PERFIL-SUGERIDO.md` y en el primer correo semanal. No vuelve a insistir.
- **Empleo sin fricción**: por defecto envía las ofertas que publican correo y te lista las de LinkedIn en el correo semanal (o solo las de correo: `jobs-config --mode email_only`).

Siendo honestos, los únicos dos toques que quedan: **renovar el acceso a LinkedIn cada 60 días** (1 minuto: el correo de aviso trae los enlaces) y, si quieres, **postular a las ofertas de LinkedIn** que encontró (enlace y carta listos). Responder comentarios sigue siendo cosa tuya.

## Pruébalo en 1 minuto sin conectar nada

**1. Instala el plugin** con un solo comando en tu terminal:

```bash
claude plugin marketplace add samuelmora01/kairo && claude plugin install kairo@kairo
```

En la extensión de VS Code: escribe `/plugins`, en **Marketplaces** añade `samuelmora01/kairo` e instala **kairo** desde **Plugins**. Necesitas Node.js 18 o superior.

**2. Escribe `/kairo:start`** y dale tu hoja de vida o tu perfil de LinkedIn en PDF (LinkedIn → tu perfil → Más → Guardar como PDF). Deduce tu profesión, nivel, ciudad y palabras clave de empleo, y solo te pregunta lo que falta (tu objetivo y la modalidad que buscas). ¿Sin PDF? Un formulario de 1 minuto.

**3. Pide un post**: `/kairo:linkedin antes y después de la cocina que remodelamos` o `… 5 trucos de limpieza que uso cada día`. Recibes el texto (puntuado para alcance) y su imagen o carrusel en una carpeta, listos para pegar en LinkedIn. Sin app de LinkedIn y sin token.

**Cuando quieras que publique solo**, `/kairo:start` te ofrece el siguiente paso, uno a la vez: conectar LinkedIn (una app gratis y un token, 3 minutos; la página explica la página de empresa que pide LinkedIn: la creas en 1 minuto y tus posts igual salen en tu perfil personal) y luego `/kairo:cloud`, que crea tu repositorio privado, guarda los secretos con la CLI de GitHub, instala el workflow, crea las tareas programadas y termina con un chequeo "todo verde".

Valores por defecto sensatos, nada que configurar: revisión antes de publicar, tu zona horaria detectada, 2 posts por semana, horas aprendidas de tus resultados y tu **voz aprendida sola** de lo que publicas y de cómo editas los borradores (o pega 2-3 posts tuyos, o importa la exportación de LinkedIn: tú eliges). El correo para postulaciones se pide solo la primera vez que una oferta publica una dirección; las claves de imágenes con IA nunca al inicio.

El acceso de LinkedIn dura 60 días: el plugin te avisa 7 días antes y `/kairo:start` (o `kairo renew`) abre una página de un solo paso para pegar un token nuevo, que también actualiza el secreto de GitHub. Si caduca, los posts en cola esperan; ninguno se pierde. `kairo doctor --fix` arregla solo lo que puede.

## Uso

Empieza con `/kairo:start` (te dice el siguiente paso). Después, dos comandos; usa uno o los dos:

| Comando | Qué hace |
|---|---|
| `/kairo:linkedin` | **Publicaciones.** La primera vez: conecta LinkedIn, aprende tu estilo de tus posts anteriores y activa el piloto automático (se escribe, se diseña y se publica solo). Después: `… <idea>` escribe ese post, `… semana` planea la semana, `… reporte` muestra qué funciona, y un `.xlsx` de estadísticas le enseña tus números reales |
| `/kairo:jobs` | **Búsqueda de empleo en LinkedIn.** La primera vez: tu hoja de vida, la búsqueda según tu perfil (palabras clave, ciudad, remoto / presencial / híbrido) y la búsqueda automática. Después: busca ya, `… estado` muestra lo pendiente, `… <empresa> me llamó` registra respuestas y te ayuda a preparar la entrevista |

También puedes pedirlo con tus palabras, por ejemplo: *"convierte este artículo en un carrusel y prográmalo para el martes por la mañana"*.

## Piloto automático en la nube (sin tu ordenador)

`/kairo:linkedin` lo monta la primera vez y convierte un repositorio **privado** de GitHub en tu piloto automático:

- **GitHub Actions** (gratis) publica la cola cada 20 minutos. Por defecto nunca comenta en tus propios posts (tú respondes a la gente); activa `self_comments` en la configuración si quieres un primer comentario automático y otro de seguimiento ~2,5 h después.
- Una **tarea semanal de Claude** sigue `WEEKLY_WRITER.md`: lee tu perfil, tus lecciones y resultados, escribe la semana sobre tu oficio (con carruseles), revisa cada post (puntuación ≥ 85, sin duplicados, datos reales y verificables) y lo programa.
- Tu token solo vive en un **secreto** de GitHub. Si está a punto de caducar, el workflow falla y GitHub te avisa por correo con 7 días de margen.
- **Imágenes de diseñador, gratis y sin configurar nada**: Claude diseña la imagen de cada post en HTML/CSS sobre el kit de diseño incluido (tipografías Anton, Permanent Marker, Inter y JetBrains Mono) en el estilo de tu perfil —`clean-pro`, `warm`, `elegant`, `photo` o `neon-tech`— y Chrome la dibuja como PNG vertical de 1080×1620. Cada palabra sale exacta, una revisión automática detecta desbordes, emojis y espacios vacíos, y Claude mira cada imagen y la corrige antes de programarla. Sin cuentas, sin claves, sin costo. Pruébalo: `kairo render-html diseño.html --style warm`.
- **Arte con IA opcional**: si quieres ilustraciones hechas por un modelo de imagen, agrega un token gratis de Cloudflare Workers AI (`CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`) o una clave de Gemini (`GEMINI_API_KEY`) como secretos; así también tienes los diseños `ai`, `poster` e `infographic` (revisados, con respaldo de texto exacto). Nada los necesita.
- **Gasta pocos tokens**: las herramientas del plugin ocupan ~4k tokens por conversación, el escritor semanal lee un resumen de ~3.5k tokens (`brief`) en lugar de todo el historial, y el análisis, la publicación y los envíos los hace GitHub sin Claude.
- **Estadísticas sin Excel (opcional)**: con el permiso gratuito `r_member_postAnalytics` de LinkedIn (Community Management API, se solicita) GitHub lee a diario las impresiones de cada post. `/kairo:linkedin estadísticas automáticas` te guía; el token va en el secreto `LINKEDIN_ANALYTICS_TOKEN`.
- **Aprende de los números reales de LinkedIn**: una vez al mes sube la exportación de estadísticas (`.xlsx`, Estadísticas → Contenido → Exportar) a `data/inbox/`. GitHub lo importa en minutos, lo archiva y reescribe `data/INSIGHTS.md` (qué funciona, qué no, mejor día y hora, qué hacer ahora). Si empiezas: importa también la copia de tus datos de LinkedIn (Configuración → Privacidad de datos → Obtener una copia → Publicaciones), que trae el texto y la hora de cada post, así se conocen los temas y las horas desde el primer día; el escritor semanal añade o quita lecciones con esa evidencia, reordena tus días y horas y te resume lo que aprendió.
- **Experimento de formato**: `data/experiment.json` alterna un carrusel PDF y una sola imagen para los posts de consejos y pasos, y guarda la ganadora como lección.
- **Búsqueda de empleo en LinkedIn Jobs**: `/kairo:jobs` busca en las ofertas públicas de LinkedIn (sin iniciar sesión) con las palabras clave, la ciudad y la modalidad de tu perfil —remoto (`f_WT=2`), presencial en tu ciudad (`f_WT=1`) o híbrido (`f_WT=3`), últimos 7 días—, lee cada oferta antes de decidir (y comprueba la modalidad en su texto: el filtro de LinkedIn no siempre acierta) y escribe una carta específica para cada una que encaja, solo con lo que dice tu hoja de vida. El enlace y la carta te esperan en `data/jobs/PENDIENTES.md`: postulas con tu propia sesión de LinkedIn en un minuto. Solo cuando el texto de una oferta publica un correo de postulación se puede enviar por ti, con tu hoja de vida adjunta (pocas por día, en horario laboral, nunca dos veces a la misma empresa, nunca a un correo adivinado); para eso hacen falta dos secretos, `SMTP_USER` y `SMTP_PASSWORD` (en Gmail una [contraseña de aplicación](https://myaccount.google.com/apppasswords), nunca tu contraseña normal). `JOB_HUNTER.md` lo corre como tarea programada.
- Modo de aprobación en `profile.md`: `autopilot`, `veto` (salen salvo que los borres de `data/queue.json`) o `review`.

## Límites (de LinkedIn, no del plugin)

- Las apps gratuitas no pueden leer las estadísticas de un perfil personal, así que apuntas tú los números (`report` lo deja en un minuto).
- La API no permite programar publicaciones, por eso el plugin guarda una cola: la publica tu ordenador (encendido) o GitHub Actions (modo nube).
- Postular en LinkedIn requiere tu propia sesión, así que el plugin deja cada postulación lista (enlace + carta) en vez de hacer clic por ti. Las ofertas públicas que lee pueden cambiar de formato o limitar las consultas; en ese caso lo dice y vuelve a intentarlo más tarde.
- Las apps gratuitas no pueden leer comentarios ni el feed, así que responder comentarios sigue siendo cosa tuya. Cada mes puedes exportar Estadísticas → Contenido y darle el `.xlsx` a `/kairo:linkedin` (o dejarlo en `data/inbox/` en modo nube).

## Si venías de linkedin-autopilot

Kairo es el mismo plugin con otro nombre (LinkedIn no permite su nombre en productos de terceros). Tus datos no cambian:

- **Reinstala una vez**: `claude plugin marketplace add samuelmora01/kairo && claude plugin install kairo@kairo` (luego puedes quitar el plugin viejo `linkedin-autopilot`). Los comandos ahora son `/kairo:start`, `/kairo:linkedin`, `/kairo:jobs`, `/kairo:cloud`; las herramientas MCP siguen llamándose `linkedin_*`.
- **Datos**: si existe `~/.linkedin-autopilot/` se sigue usando (las instalaciones nuevas usan `~/.kairo/`); `LINKEDIN_AUTOPILOT_HOME` sigue funcionando y `KAIRO_HOME` tiene prioridad. Cola, perfil, lecciones e historial se leen igual.
- **CLI**: `kairo …`; `linkedin-autopilot …` queda como alias. La publicación automática en tu ordenador sigue funcionando (el lanzador acepta los dos nombres y se actualiza solo en la siguiente sesión de Claude Code).
- **Repo de la nube**: vuelve a ejecutar `kairo init-cloud <carpeta del repo> --repo dueño/nombre` (o `/kairo:cloud`): escribe `.github/workflows/kairo.yml`, **borra el viejo `linkedin-autopilot.yml`** (para que nunca corran los dos) y actualiza `WEEKLY_WRITER.md` y `JOB_HUNTER.md`. Mientras tanto el workflow viejo sigue funcionando: el repo del plugin conserva un enlace `plugins/linkedin-autopilot` → `plugins/kairo` y GitHub redirige la URL anterior.

## Cambios

- **0.18.0** — Nuevo nombre: **Kairo** (antes linkedin-autopilot): comandos `/kairo:*`, CLI `kairo` (con el alias viejo), workflow `kairo.yml`, `~/.kairo` / `KAIRO_HOME` leyendo también la carpeta y la variable anteriores.
- **0.17.0** — Cualquier profesión: perfil profesional, publicaciones y estilos de diseño por oficio, empleo solo en LinkedIn Jobs; empezar en un minuto sin conectar; cero mantenimiento (cola que se repara sola, avisos solo cuando hacen falta, correo semanal opcional).
- **0.16.0 y anteriores** — ver el historial de git.

## Licencia

MIT © samuelmora01
