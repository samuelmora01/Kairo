# Kairo (plugin de Claude Code): instrucciones para sesiones de Claude

- Idioma: responde a Samuel en español claro.
- Commits: `git -c user.name=samuelmora01 -c user.email=samuelmora01@users.noreply.github.com`. **Nunca** agregues líneas Co-Authored-By, Claude-Session ni ninguna atribución a Claude. Push directo a main, sin pull requests, salvo que se pida una rama.
- Código en `plugins/kairo` (Node ≥ 18, **cero dependencias**). Pruebas: `cd plugins/kairo && npm test`. Si tocas el manifiesto o las skills, también `claude plugin validate`.
- Compatibilidad obligatoria: datos existentes, alias `linkedin-autopilot` y `LINKEDIN_AUTOPILOT_HOME`/`KAIRO_HOME`. Herramientas MCP por debajo de 20.000 caracteres en total.
- Versión: súbela igual en `plugins/kairo/package.json` y `plugins/kairo/.claude-plugin/plugin.json`; README.md y README.es.md siempre en sincronía.
- Si cambias `cloud/weekly-writer.md`, `cloud/job-hunter.md` o `cloud/workflow.yml`, avisa: el repo de datos de Samuel (samuelmora01/linkedin-autopilot-data) debe regenerarse.
- Ahorro de cupo: usa el equipo de `.claude/agents/` (arquitecto → desarrollador → qa → documentador), un agente a la vez; no imprimas archivos enteros; corre solo las pruebas necesarias.
