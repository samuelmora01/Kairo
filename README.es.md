# LinkedIn Autopilot para Claude Code

**Escribe, programa y publica en tu perfil personal de LinkedIn posts pensados para el alcance, desde Claude Code y con la API oficial de LinkedIn. Gratis, sin programadores de terceros y sin dependencias.**

> Proyecto no oficial. Sin relación con LinkedIn Corporation.

## Qué hace

- ✍️ **Escribe posts que se leen.** Incluye una guía de crecimiento (ganchos de menos de 140 caracteres, tiempo de lectura, carruseles, nada de enlaces en el cuerpo, 0-3 hashtags y una pregunta concreta al final) y un revisor que comprueba cada borrador antes de publicarlo.
- 🚀 **Publica en tu perfil**: texto, imágenes (1-20), carruseles PDF, encuestas y enlaces, con un **primer comentario** opcional para poner los enlaces.
- 🗓️ **Programa posts.** La API de LinkedIn no permite programar publicaciones de perfiles personales, así que el plugin guarda una cola local y una tarea de cron la publica.
- 📈 **Aprende de tus números.** Apuntas las impresiones, reacciones y comentarios de cada post, y `report` te dice qué formatos, ganchos, días, horas y temas te funcionan a *ti*.
- 🤖 **Piloto automático (opcional).** Un cron semanal ejecuta `claude -p "/linkedin-autopilot:plan-week autopilot"` y la semana se escribe y se programa sola.
- 🔒 **Tus datos se quedan en tu ordenador** (`~/.linkedin-autopilot/`, el token con permisos 600).

## Instalación

```bash
claude plugin marketplace add GITHUB_USER/linkedin-autopilot
```

```bash
claude plugin install linkedin-autopilot@linkedin-autopilot
```

Necesita Node.js 18 o superior.

## Conectar LinkedIn (una vez, ~5 minutos)

En Claude Code ejecuta `/linkedin-autopilot:setup` y te guía paso a paso. En resumen:

1. Crea una app gratis en <https://www.linkedin.com/developers/apps>. LinkedIn pide vincular una página de empresa; sirve cualquiera que administres.
2. En **Products**, añade **Share on LinkedIn** y **Sign In with LinkedIn using OpenID Connect**. Los dos se aprueban al instante.
3. En **Auth**, añade la URL de redirección `http://localhost:8765/callback`.
4. Ejecuta `/plugin configure linkedin-autopilot@linkedin-autopilot` y pega el Client ID y el Client Secret. El secreto se guarda en el almacén de credenciales de Claude Code, nunca en el chat. Después pide a Claude que conecte LinkedIn, o ejecuta `linkedin-autopilot auth` en una terminal.

El token dura **60 días** y LinkedIn no da renovación automática a las apps de autoservicio. Hay que volver a iniciar sesión cada dos meses (1 minuto); el plugin avisa 7 días antes.

## Uso

| Comando | Qué hace |
|---|---|
| `/linkedin-autopilot:post <idea>` | Escribe un post con 2 ganchos a elegir, lo revisa y, cuando lo apruebas, lo publica o lo programa |
| `/linkedin-autopilot:plan-week [n] [autopilot]` | Escribe y programa la semana a partir de tus temas y de tus resultados anteriores |
| `/linkedin-autopilot:report` | Apunta tus números y te dice qué cambiar |
| `/linkedin-autopilot:setup` | Conectar, renovar el token y definir tu perfil de contenido |

También puedes pedirlo con tus palabras, por ejemplo: *"escribe un post sobre lo que aprendí liderando mi primer equipo y prográmalo para el martes a las 8:30"*.

### Publicación automática

```bash
linkedin-autopilot cron
```

Añade la línea que imprime con `crontab -e`. Comprueba la cola cada 10 minutos, y el ordenador tiene que estar encendido a la hora de publicar. Vuelve a ejecutarlo después de actualizar el plugin, porque la ruta incluye la versión.

## Cómo funciona

- **Posts API** (`POST /rest/posts`), **Images API** y **Documents API**.
- **Versión de la API automática.** La cabecera `LinkedIn-Version` se elige sola: el plugin empieza por el mes pasado y retrocede si LinkedIn la rechaza.
- **Escapado del formato "little text".** Sin él, los posts con paréntesis se cortan. El plugin lo escapa todo salvo los `#hashtags` y las menciones `@[Nombre](urn:li:person:…)`.

### Límites (de LinkedIn, no del plugin)

- Las estadísticas de perfiles personales no están disponibles para apps de autoservicio, así que los números los apuntas tú (te lleva un minuto).
- La API no permite programar publicaciones, por eso existen la cola local y el cron.
- La subida de vídeo todavía no está implementada.

## Licencia

MIT © AUTHOR_NAME
