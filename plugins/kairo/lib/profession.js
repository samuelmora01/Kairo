'use strict';
/**
 * The professional profile is the centre of everything: what the user does (any trade or
 * profession, not only tech), their sector, level, city, goal, language and the work mode they
 * want. From it we derive the content pillars, the tone, the visual style of the designs and
 * the LinkedIn Jobs search (keywords, location, remote/on-site/hybrid).
 *
 * profile.md stays a human-editable Markdown list ("- Label: value"). Old profiles (role,
 * topics, audience…) keep working: missing fields are derived from the role.
 */
const fs = require('fs');
const store = require('./store');

const STYLES = ['neon-tech', 'clean-pro', 'warm', 'elegant', 'photo'];
const GOALS = ['brand', 'job', 'clients'];
const WORK_MODES = ['remote', 'onsite', 'hybrid', 'any'];
const LEVELS = ['entry', 'mid', 'senior', 'lead', 'owner'];

// Profession families. Order matters: the first family whose pattern matches wins.
const FAMILIES = [
  {
    id: 'architecture',
    match: /arquitect|architect|interioris|interior design|dise[nñ]ador[a]? de interiores|ingenier[oa] civil|civil engineer|maestro de obra|construcci|construction|residente de obra|site manager|top[oó]graf|survey|urbanis|paisajis|landscape|dibujante|draftsman|bim/i,
    label: { es: 'Arquitectura, diseño y construcción', en: 'Architecture, design and construction' },
    pillars: { es: ['proyectos reales (antes y después)', 'procesos y decisiones de diseño', 'materiales, costos y normativa explicados', 'lecciones de obra'], en: ['real projects (before and after)', 'design process and decisions', 'materials, costs and codes explained', 'lessons from the site'] },
    tone: { es: 'visual, preciso y apasionado por el detalle', en: 'visual, precise and passionate about detail' },
    style: 'elegant', alt_styles: ['photo', 'clean-pro'],
    ideas: { es: ['Antes y después de un proyecto, con el problema y la solución', 'El proceso de un proyecto en 5 pasos (de boceto a obra)', 'Un error común al remodelar y cómo evitarlo', 'Materiales comparados: costo, duración, mantenimiento', 'Detrás de cámaras de una obra (foto real del trabajo)'], en: ['Before and after of a project, with the problem and the solution', 'A project in 5 steps (sketch to site)', 'A common renovation mistake and how to avoid it', 'Materials compared: cost, lifespan, upkeep', 'Behind the scenes on site (a real photo of the work)'] },
    proof: { es: 'm², plazos, presupuestos, normas citadas por su nombre', en: 'square metres, deadlines, budgets, codes cited by name' },
    titles: { es: ['arquitecto', 'arquitecta', 'diseñador de interiores', 'residente de obra'], en: ['architect', 'interior designer', 'site manager'] },
  },
  {
    id: 'tech',
    match: /desarroll|developer|programad|programmer|software|full ?stack|front ?end|back ?end|devops|\bsre\b|\bqa\b|tester|testing|ingenier[oa] de (sistemas|software|datos|datos)|data (engineer|scien|analyst)|cient[ií]fic[oa] de datos|analista de datos|machine learning|\bia\b|\bai\b|ciberseg|cybersec|sysadmin|soporte t[eé]cnico|t[eé]cnic[oa] (en|de) sistemas|tecnolog|technology|it support|cloud|\bux\b|\bui\b|product manager|scrum/i,
    label: { es: 'Tecnología', en: 'Technology' },
    pillars: { es: ['herramientas y comandos útiles', 'buenas prácticas', 'carrera en tecnología', 'proyectos y aprendizajes'], en: ['useful tools and commands', 'best practices', 'tech careers', 'projects and learnings'] },
    tone: { es: 'cercano, claro y práctico', en: 'friendly, clear and practical' },
    style: 'neon-tech', alt_styles: ['clean-pro'],
    ideas: { es: ['Chuleta de comandos o atajos (probados)', 'Comparativa de dos herramientas', 'Un bug real y cómo lo resolviste', 'Lo que aprendiste en tu último proyecto', 'Errores de principiante y cómo evitarlos'], en: ['Cheat-sheet of commands or shortcuts (tested)', 'Two tools compared', 'A real bug and how you fixed it', 'What your last project taught you', 'Beginner mistakes and how to avoid them'] },
    proof: { es: 'comandos probados, versiones, nombres exactos de herramientas, métricas del proyecto', en: 'tested commands, versions, exact tool names, project metrics' },
    titles: { es: ['desarrollador', 'desarrolladora', 'ingeniero de software'], en: ['developer', 'software engineer'] },
  },
  {
    id: 'health',
    match: /enfermer|nurse|nursing|m[eé]dic|doctor|physician|odont|dentist|fisioterap|physiotherap|psic[oó]log|psycholog|nutricion|nutritionist|dietitian|farmac|pharmac|param[eé]dic|cuidador|caregiver|terapeut|therapist|bacteri[oó]log|laboratorista|regente|instrumentador|auxiliar de enfermer|veterinar|optometr|fonoaudi|salud|health/i,
    label: { es: 'Salud y cuidado', en: 'Health and care' },
    pillars: { es: ['consejos de salud prácticos y verificados', 'la vida real del oficio', 'cuidado del paciente y humanidad', 'formación y crecimiento profesional'], en: ['practical, verified health tips', 'the real day-to-day of the job', 'patient care and humanity', 'training and professional growth'] },
    tone: { es: 'humano, empático y riguroso', en: 'human, empathetic and rigorous' },
    style: 'clean-pro', alt_styles: ['warm', 'photo'],
    ideas: { es: ['Un turno real: lo que nadie ve', 'Mitos y verdades (con la fuente oficial)', 'Checklist de prevención para pacientes o familias', 'Una lección que te dejó un paciente (sin datos que lo identifiquen)', 'Cómo te preparas para una certificación o especialización'], en: ['A real shift: what nobody sees', 'Myths and facts (with the official source)', 'A prevention checklist for patients or families', 'A lesson a patient taught you (no identifying details)', 'How you prepare for a certification or specialty'] },
    proof: { es: 'guías y fuentes oficiales (OMS, ministerio de salud), años de experiencia, certificaciones; nunca datos de pacientes', en: 'official guidelines and sources (WHO, health ministry), years of experience, certifications; never patient data' },
    titles: { es: ['enfermera', 'enfermero', 'auxiliar de enfermería'], en: ['nurse', 'nursing assistant'] },
  },
  {
    id: 'cleaning',
    match: /aseo|limpieza|cleaning|cleaner|janitor|housekeep|camarer[oa] de piso|conserje|servicios generales|empleada dom[eé]stica|dom[eé]stic|lavander|laundry|desinfecci|ni[nñ]era|nanny|cuidado del hogar/i,
    label: { es: 'Aseo, limpieza y servicios', en: 'Cleaning and services' },
    pillars: { es: ['consejos prácticos de limpieza y organización', 'confiabilidad y buen servicio', 'seguridad y productos correctos', 'logros y trabajos realizados'], en: ['practical cleaning and organisation tips', 'reliability and good service', 'safety and the right products', 'achievements and finished jobs'] },
    tone: { es: 'cercano, sencillo y orgulloso del trabajo bien hecho', en: 'warm, simple and proud of work well done' },
    style: 'warm', alt_styles: ['photo', 'clean-pro'],
    ideas: { es: ['Antes y después de un espacio (foto real, con permiso)', '5 trucos de organización que uso cada día', 'Qué productos NO mezclar (seguridad)', 'Cómo organizo mi jornada para cumplir siempre a tiempo', 'Lo que aprendí atendiendo a mis clientes o en mi empresa'], en: ['Before and after of a space (real photo, with permission)', '5 organisation tricks I use every day', 'Which products NOT to mix (safety)', 'How I plan my day to always finish on time', 'What serving clients taught me'] },
    proof: { es: 'tiempos reales, número de espacios o clientes atendidos, fichas de seguridad de los productos, certificados', en: 'real times, number of spaces or clients served, product safety sheets, certificates' },
    titles: { es: ['auxiliar de aseo', 'personal de limpieza', 'operario de aseo', 'camarera de piso'], en: ['cleaner', 'housekeeper', 'janitor'] },
  },
  {
    id: 'trades',
    match: /electricist|electrician|plomer|plumber|fontaner|mec[aá]nic|mechanic|soldad|welder|carpinter|carpenter|pintor|painter|t[eé]cnico de mantenimiento|maintenance tech|mantenimiento|refrigeraci|hvac|cerrajer|locksmith|alba[nñ]il|bricklayer|instalador|installer|operari[oa]|operator|t[eé]cnico/i,
    label: { es: 'Oficios técnicos y mantenimiento', en: 'Skilled trades and maintenance' },
    pillars: { es: ['trabajos reales y cómo se resolvieron', 'seguridad en el trabajo', 'consejos de mantenimiento para clientes', 'herramientas y oficio'], en: ['real jobs and how they were solved', 'safety at work', 'maintenance tips for clients', 'tools and craft'] },
    tone: { es: 'directo, práctico y confiable', en: 'direct, practical and trustworthy' },
    style: 'photo', alt_styles: ['warm', 'clean-pro'],
    ideas: { es: ['Una falla real: síntoma, causa y solución', 'Señales de que algo necesita mantenimiento', 'La herramienta que más uso y por qué', 'Errores caseros que salen caros', 'Normas de seguridad que sigo siempre'], en: ['A real fault: symptom, cause and fix', 'Signs that something needs maintenance', 'The tool I use most and why', 'DIY mistakes that cost a lot', 'Safety rules I always follow'] },
    proof: { es: 'trabajos realizados, normas técnicas por su nombre, certificados (p. ej. trabajo en alturas)', en: 'jobs done, technical codes by name, certificates (e.g. working at heights)' },
    titles: { es: ['técnico de mantenimiento', 'electricista', 'operario'], en: ['maintenance technician', 'electrician', 'operator'] },
  },
  {
    id: 'sales',
    match: /vended|venta|sales|comercial|asesor[a]? comercial|ejecutiv[oa] de (cuenta|ventas)|account (executive|manager)|business development|key account|retail|cajer|cashier|tienda|store|inmobiliari|real estate|realtor|seguros|insurance|call center|telemercad|atenci[oó]n al cliente|customer (service|success)|servicio al cliente/i,
    label: { es: 'Ventas y atención al cliente', en: 'Sales and customer service' },
    pillars: { es: ['cómo ayudo a mis clientes a decidir', 'historias reales de ventas y servicio', 'técnicas de negociación y seguimiento', 'resultados y aprendizajes'], en: ['how I help clients decide', 'real sales and service stories', 'negotiation and follow-up techniques', 'results and learnings'] },
    tone: { es: 'cercano, seguro y orientado a resultados', en: 'friendly, confident and results-driven' },
    style: 'warm', alt_styles: ['clean-pro', 'photo'],
    ideas: { es: ['La objeción más común y cómo la respondo', 'Una venta que casi pierdo y qué aprendí', 'Mi rutina de seguimiento en 4 pasos', 'Lo que un cliente valora más que el precio', 'Resultados del trimestre y qué los hizo posibles'], en: ['The most common objection and how I answer it', 'A sale I almost lost and what I learned', 'My 4-step follow-up routine', 'What a client values more than price', 'This quarter\'s results and what made them possible'] },
    proof: { es: 'cifras reales (metas cumplidas, clientes, tasa de cierre) que puedas compartir', en: 'real numbers (targets met, clients, close rate) you are allowed to share' },
    titles: { es: ['asesor comercial', 'ejecutivo de ventas', 'vendedor'], en: ['sales representative', 'account executive'] },
  },
  {
    id: 'finance',
    match: /contad|accountant|contabil|accounting|auditor|audit|financ|tesorer|treasur|bookkeep|tribut|impuest|\btax|revisor fiscal|n[oó]mina|payroll|cartera|facturaci|billing|banc|bank/i,
    label: { es: 'Contabilidad y finanzas', en: 'Accounting and finance' },
    pillars: { es: ['impuestos y fechas clave explicados', 'finanzas claras para pymes y personas', 'errores contables comunes', 'herramientas y procesos'], en: ['taxes and key dates explained', 'clear finance for small businesses and people', 'common accounting mistakes', 'tools and processes'] },
    tone: { es: 'claro, confiable y didáctico', en: 'clear, trustworthy and educational' },
    style: 'clean-pro', alt_styles: ['elegant'],
    ideas: { es: ['Calendario tributario del mes (con la fuente oficial)', '5 errores que cuestan multas', 'Un concepto financiero explicado con un ejemplo', 'Checklist de cierre mensual', 'Cómo una pyme ordenó sus cuentas (caso sin datos privados)'], en: ['This month\'s tax calendar (with the official source)', '5 mistakes that lead to fines', 'A finance concept explained with an example', 'Month-end close checklist', 'How a small business got its books in order (no private data)'] },
    proof: { es: 'normas y fechas oficiales (DIAN, SAT, IRS…), cifras con su fuente', en: 'official rules and dates (tax authority), figures with their source' },
    titles: { es: ['contador', 'contadora', 'auxiliar contable', 'analista financiero'], en: ['accountant', 'financial analyst'] },
  },
  {
    id: 'education',
    match: /docente|profesor|teacher|maestr[oa]|tutor|educador|educator|pedagog|instructor|formador|trainer|orientador|coordinador acad/i,
    label: { es: 'Educación y formación', en: 'Education and training' },
    pillars: { es: ['estrategias que funcionan en el aula', 'historias de alumnos (sin datos personales)', 'recursos para familias y colegas', 'aprendizaje continuo'], en: ['strategies that work in class', 'student stories (no personal data)', 'resources for families and colleagues', 'lifelong learning'] },
    tone: { es: 'inspirador, paciente y práctico', en: 'inspiring, patient and practical' },
    style: 'warm', alt_styles: ['clean-pro'],
    ideas: { es: ['Una actividad que funcionó y cómo replicarla', 'Errores que cometí como docente nuevo', 'Recursos gratuitos que recomiendo', 'Cómo manejo una situación difícil en clase', 'Lo que me enseñaron mis estudiantes este año'], en: ['An activity that worked and how to repeat it', 'Mistakes I made as a new teacher', 'Free resources I recommend', 'How I handle a hard moment in class', 'What my students taught me this year'] },
    proof: { es: 'resultados del grupo, metodologías por su nombre, fuentes', en: 'class results, methods by name, sources' },
    titles: { es: ['docente', 'profesor', 'tutor'], en: ['teacher', 'tutor'] },
  },
  {
    id: 'hospitality',
    match: /cocin|chef|\bcook|mesero|camarero|waiter|waitress|bartender|barista|hotel|hospitality|recepcionista de hotel|turismo|tourism|gu[ií]a tur|panader|baker|pasteler|pastry|restaurante|restaurant|catering/i,
    label: { es: 'Gastronomía, hotelería y turismo', en: 'Food, hospitality and tourism' },
    pillars: { es: ['detrás de cámaras del servicio', 'técnicas y recetas del oficio', 'experiencia del cliente', 'trabajo en equipo bajo presión'], en: ['behind the scenes of service', 'techniques and recipes of the trade', 'guest experience', 'teamwork under pressure'] },
    tone: { es: 'cálido, apasionado y cercano', en: 'warm, passionate and friendly' },
    style: 'photo', alt_styles: ['warm', 'elegant'],
    ideas: { es: ['Un servicio de noche lleno: cómo nos organizamos', 'Una técnica básica bien explicada', 'Lo que convierte a un cliente en cliente fiel', 'Errores de higiene que se ven en todas partes', 'Foto real del plato o del lugar y su historia'], en: ['A packed night service: how we organise', 'A basic technique explained well', 'What turns a guest into a regular', 'Hygiene mistakes you see everywhere', 'A real photo of the dish or place and its story'] },
    proof: { es: 'tiempos, cantidades, certificados de manipulación de alimentos, reseñas reales', en: 'times, quantities, food-handling certificates, real reviews' },
    titles: { es: ['cocinero', 'auxiliar de cocina', 'mesero', 'recepcionista'], en: ['cook', 'server', 'receptionist'] },
  },
  {
    id: 'creative',
    match: /marketing|mercade|community manager|social media|dise[nñ]ador[a]? gr[aá]fic|graphic design|dise[nñ]o|designer|fot[oó]graf|photograph|redactor|copywriter|periodist|journalist|contenido|content|publicist|publicidad|advertising|video|audiovisual|ilustrador|illustrator|animador|animator/i,
    label: { es: 'Marketing y creatividad', en: 'Marketing and creative' },
    pillars: { es: ['casos y resultados de campañas', 'proceso creativo', 'tendencias explicadas con criterio', 'consejos accionables'], en: ['campaign cases and results', 'creative process', 'trends explained with judgement', 'actionable tips'] },
    tone: { es: 'creativo, claro y con criterio', en: 'creative, clear and opinionated' },
    style: 'elegant', alt_styles: ['neon-tech', 'photo'],
    ideas: { es: ['Antes y después de una pieza o campaña', 'Mi proceso creativo en 5 pasos', 'Una tendencia que no seguiría y por qué', 'Lo que aprendí de una campaña que no funcionó', 'Herramientas que uso cada semana'], en: ['Before and after of a piece or campaign', 'My creative process in 5 steps', 'A trend I would not follow and why', 'What a failed campaign taught me', 'Tools I use every week'] },
    proof: { es: 'resultados medidos (alcance, conversiones) que puedas compartir, portafolio real', en: 'measured results (reach, conversions) you may share, real portfolio' },
    titles: { es: ['diseñador gráfico', 'community manager', 'analista de marketing'], en: ['graphic designer', 'marketing specialist'] },
  },
  {
    id: 'logistics',
    match: /log[ií]stic|bodega|warehouse|almac[eé]n|inventari|inventory|conductor|driver|transport|despach|dispatch|mensajer|courier|domiciliari|compras|purchasing|supply chain|cadena de suministro|operaciones|operations|montacarg|forklift/i,
    label: { es: 'Logística, transporte y operaciones', en: 'Logistics, transport and operations' },
    pillars: { es: ['cómo se mueve la operación por dentro', 'seguridad y orden', 'mejoras de procesos con resultados', 'puntualidad y responsabilidad'], en: ['how operations really work', 'safety and order', 'process improvements with results', 'punctuality and responsibility'] },
    tone: { es: 'directo, organizado y confiable', en: 'direct, organised and reliable' },
    style: 'clean-pro', alt_styles: ['photo', 'warm'],
    ideas: { es: ['Un día en la operación (foto real)', 'Cómo reduje errores de inventario o entregas', 'Checklist de seguridad antes de empezar', 'Lo que pasa cuando un pedido llega tarde', 'Herramientas o métodos que ordenan una bodega'], en: ['A day in operations (real photo)', 'How I cut inventory or delivery errors', 'Safety checklist before starting', 'What happens when an order is late', 'Tools or methods that keep a warehouse in order'] },
    proof: { es: 'cifras de entregas, tiempos, licencias y certificados', en: 'delivery numbers, times, licences and certificates' },
    titles: { es: ['auxiliar de bodega', 'conductor', 'analista de logística'], en: ['warehouse associate', 'driver', 'logistics analyst'] },
  },
  {
    id: 'admin',
    match: /abogad|lawyer|attorney|legal|jur[ií]dic|notar|recursos humanos|human resources|\bhr\b|reclut|recruit|talento humano|talent|asistente administrativ|administrativ|administrative|secretari|recepcionista|receptionist|office|oficina|gerente|manager|administrador|coordinador|coordinator|asistente/i,
    label: { es: 'Administración, legal y talento humano', en: 'Admin, legal and people' },
    pillars: { es: ['procesos claros y ordenados', 'consejos prácticos de tu área', 'liderazgo y trabajo en equipo', 'aprendizajes del día a día'], en: ['clear, organised processes', 'practical tips from your field', 'leadership and teamwork', 'day-to-day learnings'] },
    tone: { es: 'profesional, claro y cercano', en: 'professional, clear and approachable' },
    style: 'clean-pro', alt_styles: ['elegant', 'warm'],
    ideas: { es: ['Un proceso que ordené y cuánto tiempo ahorró', 'Errores comunes en tu área y cómo evitarlos', 'Una norma o cambio explicado en simple (con la fuente)', 'Plantilla o checklist que uso', 'Lo que aprendí liderando o apoyando un equipo'], en: ['A process I organised and the time it saved', 'Common mistakes in your field and how to avoid them', 'A rule or change explained simply (with the source)', 'A template or checklist I use', 'What leading or supporting a team taught me'] },
    proof: { es: 'normas por su nombre y fuente oficial, tiempos ahorrados, resultados del equipo', en: 'rules by name and official source, time saved, team results' },
    titles: { es: ['asistente administrativo', 'analista de talento humano', 'abogado'], en: ['administrative assistant', 'HR analyst', 'lawyer'] },
  },
];

const GENERAL = {
  id: 'general',
  label: { es: 'General', en: 'General' },
  pillars: { es: ['lo que hago y cómo lo hago', 'consejos prácticos de mi oficio', 'logros y aprendizajes', 'valores en el trabajo'], en: ['what I do and how', 'practical tips from my trade', 'achievements and learnings', 'values at work'] },
  tone: { es: 'cercano, claro y práctico', en: 'friendly, clear and practical' },
  style: 'clean-pro', alt_styles: ['warm', 'photo'],
  ideas: { es: ['Un día de trabajo real', 'Un consejo práctico de tu oficio', 'Un logro y cómo llegaste ahí', 'Un error y lo que aprendiste', 'Lo que la gente no sabe de tu trabajo'], en: ['A real working day', 'A practical tip from your trade', 'An achievement and how you got there', 'A mistake and what you learned', 'What people do not know about your job'] },
  proof: { es: 'datos reales y verificables de tu trabajo', en: 'real, verifiable facts from your work' },
  titles: { es: [], en: [] },
};

const STYLE_INFO = {
  'neon-tech': { es: 'neón oscuro tecnológico (fondo oscuro, brillos, código)', en: 'dark neon tech (dark background, glow, code)' },
  'clean-pro': { es: 'limpio y profesional (fondo claro, azul sobrio, mucho aire)', en: 'clean and professional (light background, sober blue, lots of air)' },
  warm: { es: 'cálido y cercano (tonos crema y terracota, formas redondeadas)', en: 'warm and friendly (cream and terracotta, rounded shapes)' },
  elegant: { es: 'elegante (negro, marfil y dorado, tipografía fina)', en: 'elegant (black, ivory and gold, fine typography)' },
  photo: { es: 'centrado en una foto real de tu trabajo con el texto encima', en: 'built around a real photo of your work with the text on top' },
};

// Labels of profile.md lines → field keys (es and en, old and new).
const LABELS = {
  name: ['nombre', 'name'],
  role: ['profesión u oficio', 'profesion u oficio', 'profesión', 'profesion', 'oficio', 'quién soy', 'quien soy', 'quién', 'quien', 'who i am', 'profession', 'profession or trade', 'role', 'rol'],
  sector: ['sector', 'industry', 'industria'],
  level: ['nivel de experiencia', 'nivel', 'experience level', 'experience', 'experiencia', 'seniority'],
  city: ['ciudad', 'city'],
  country: ['país', 'pais', 'country'],
  goal: ['objetivo', 'goal'],
  language: ['idioma', 'language'],
  work_mode: ['modalidad de trabajo', 'modalidad', 'work mode', 'work arrangement'],
  topics: ['temas (pilares)', 'temas', 'pilares', 'topics (pillars)', 'topics', 'pillars'],
  audience: ['para quién escribo', 'para quien escribo', 'audiencia', 'audience'],
  tone: ['tono', 'tone'],
  style: ['estilo visual', 'visual style', 'estilo', 'style'],
  job_keywords: ['palabras clave de empleo', 'palabras clave', 'job keywords', 'keywords'],
  per_week: ['posts por semana', 'posts per week'],
  timezone: ['zona horaria', 'timezone'],
  approval: ['approval', 'aprobación', 'aprobacion'],
  voice: ['voz', 'voice'],
};

const clean = (s) => String(s == null ? '' : s).trim();
const isEmpty = (v) => !clean(v) || clean(v) === '-';
const fold = (s) => clean(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

function lang(p) { return fold(p && p.language).startsWith('en') || fold(p && p.language) === 'english' ? 'en' : 'es'; }

function normGoal(v) {
  const s = fold(v);
  if (!s) return null;
  if (/emple|trabajo|job|work|hired|contrat/.test(s)) return 'job';
  if (/client|negocio|venta|business|custom|freelanc|independ/.test(s)) return 'clients';
  if (/marca|brand|autoridad|authority|alcance|reach|impresion|visib/.test(s)) return 'brand';
  return GOALS.includes(s) ? s : null;
}

function normWorkMode(v) {
  const s = fold(v);
  if (!s) return null;
  if (/hibrid|hybrid/.test(s)) return 'hybrid';
  if (/remot|teletrab|casa|home/.test(s)) return 'remote';
  if (/presencial|on.?site|oficina|office|in.?person/.test(s)) return 'onsite';
  if (/cualquier|any|todas|indiferente|all/.test(s)) return 'any';
  return null;
}

function normLevel(v) {
  const s = fold(v);
  if (!s) return null;
  if (/estudiant|practicant|aprendiz|junior|sin experiencia|entry|trainee|intern|primer/.test(s)) return 'entry';
  if (/due[nñ]o|independ|freelanc|owner|emprend|negocio propio|self/.test(s)) return 'owner';
  if (/lider|jefe|gerent|director|lead|head|manager|coordinad/.test(s)) return 'lead';
  if (/senior|experto|expert|\b(8|9|1\d|[2-9]\d)\+? ?(a[nñ]os|years)/.test(s)) return 'senior';
  if (/medio|intermedi|semi|mid|\b[2-7]\+? ?(a[nñ]os|years)/.test(s)) return 'mid';
  return LEVELS.includes(s) ? s : null;
}

function normStyle(v) {
  const s = fold(v);
  if (!s) return null;
  if (STYLES.includes(s)) return s;
  if (/neon|tech|oscur|dark/.test(s)) return 'neon-tech';
  if (/limpi|clean|profes|minimal/.test(s)) return 'clean-pro';
  if (/calid|warm|cercan|friendly/.test(s)) return 'warm';
  if (/elegan|lujo|luxury|premium/.test(s)) return 'elegant';
  if (/foto|photo/.test(s)) return 'photo';
  return null;
}

/** The profession family for a role / sector text (general when nothing matches). */
function detectFamily(...texts) {
  const t = texts.filter(Boolean).join(' · ');
  return FAMILIES.find((f) => f.match.test(t)) || GENERAL;
}

function splitList(v) {
  return clean(v).split(/[,;·\n]/).map((x) => x.trim()).filter((x) => x && x !== '-');
}

/** The search terms for LinkedIn Jobs: the profession itself, without the "3 years with…" part. */
function primaryTitle(role) {
  const r = clean(role).split(/[,(;]| con | with | en | at | de \d| desde /i)[0].trim();
  return r.replace(/\s+/g, ' ').slice(0, 60);
}

/**
 * Everything the writers and the job search need, from the raw profile fields. Explicit values
 * in the profile always win over derived ones.
 */
function deriveProfile(p = {}) {
  const l = lang(p);
  const fam = detectFamily(p.role, p.sector);
  const goal = normGoal(p.goal) || 'brand';
  const style = normStyle(p.style) || fam.style;
  const level = normLevel(p.level);
  const mode = normWorkMode(p.work_mode) || 'any';
  const pillars = !isEmpty(p.topics) ? splitList(p.topics) : fam.pillars[l].slice();
  const goalPillar = {
    job: { es: 'logros concretos y disponibilidad para nuevas oportunidades', en: 'concrete achievements and openness to new opportunities' },
    clients: { es: 'casos de clientes y cómo trabajo (sin venta agresiva)', en: 'client cases and how I work (no hard selling)' },
    brand: null,
  }[goal];
  if (goalPillar && isEmpty(p.topics) && !pillars.includes(goalPillar[l])) pillars.push(goalPillar[l]);
  const title = primaryTitle(p.role);
  const keywords = !isEmpty(p.job_keywords) ? splitList(p.job_keywords) : (title ? [title] : fam.titles[l].slice(0, 1));
  const location = mode === 'remote' ? clean(p.country) || clean(p.city) : [p.city, p.country].map(clean).filter(Boolean).join(', ');
  return {
    family: fam.id,
    family_label: fam.label[l],
    language: l,
    goal,
    level,
    pillars,
    tone: !isEmpty(p.tone) ? clean(p.tone) : fam.tone[l],
    style,
    style_description: STYLE_INFO[style][l],
    alt_styles: [style, ...fam.alt_styles].filter((s, i, a) => a.indexOf(s) === i),
    content_ideas: fam.ideas[l],
    proof: fam.proof[l],
    tech: fam.id === 'tech',
    jobs: {
      keywords,
      related_titles: fam.titles[l].filter((x) => fold(x) !== fold(title)),
      location: location || null,
      work_mode: mode,
      // LinkedIn Jobs filter f_WT: 1 on-site, 2 remote, 3 hybrid (any = no filter).
      f_WT: { onsite: '1', remote: '2', hybrid: '3', any: null }[mode],
      level,
    },
  };
}

/** Read "- Label: value" lines of profile.md into fields. Unknown lines are kept in `extra`. */
function parseProfile(md) {
  const out = { extra: [] };
  const byLabel = {};
  for (const [k, labels] of Object.entries(LABELS)) for (const lb of labels) byLabel[fold(lb)] = k;
  let skip = false;
  for (const line of String(md || '').split(/\r?\n/)) {
    const h = line.match(/^\s*##\s+(.*)$/);
    if (h) {
      skip = /^(derivado|derived)\b/.test(fold(h[1])); // the plugin rewrites that part
      if (skip || /^(notas|notes)$/.test(fold(h[1]))) continue;
    }
    if (skip || /^\s*#\s/.test(line)) continue;
    const m = line.match(/^\s*[-*]\s*([^:]{1,60}):\s*(.*)$/);
    if (m) {
      // Labels in bold ("- **Quién:** texto" or "- **Quién**: texto"): drop the asterisks around both parts.
      const key = byLabel[fold(m[1]).replace(/\*/g, '').trim()];
      const value = m[2].replace(/^\*+\s*/, '').replace(/\s*\*+$/, '').trim();
      if (key && out[key] === undefined) { out[key] = value; continue; }
    }
    if (line.trim() || out.extra.length) out.extra.push(line);
  }
  while (out.extra.length && !out.extra[out.extra.length - 1].trim()) out.extra.pop();
  if (/^\s*#\s*my linkedin profile/im.test(String(md || '')) && !out.language) out.language = 'english';
  return out;
}

const L = {
  es: { title: 'Mi perfil de LinkedIn', name: 'Nombre', role: 'Profesión u oficio', sector: 'Sector', level: 'Nivel de experiencia', city: 'Ciudad', country: 'País', goal: 'Objetivo', language: 'Idioma', work_mode: 'Modalidad de trabajo', topics: 'Temas (pilares)', audience: 'Para quién escribo', tone: 'Tono', style: 'Estilo visual', job_keywords: 'Palabras clave de empleo', per_week: 'Posts por semana', timezone: 'Zona horaria', voice: 'Voz', derived: 'Derivado (lo usa el plugin; edita los campos de arriba para cambiarlo)', ideas: 'Ideas de contenido para tu oficio', proof: 'Datos que dan credibilidad', notes: 'Notas',
    goals: { brand: 'marca personal', job: 'conseguir empleo', clients: 'conseguir clientes' }, modes: { remote: 'remoto', onsite: 'presencial', hybrid: 'híbrido', any: 'cualquiera' }, levels: { entry: 'junior / sin experiencia', mid: 'intermedio', senior: 'senior', lead: 'líder / gerente', owner: 'independiente / dueño de negocio' } },
  en: { title: 'My LinkedIn profile', name: 'Name', role: 'Profession or trade', sector: 'Sector', level: 'Experience level', city: 'City', country: 'Country', goal: 'Goal', language: 'Language', work_mode: 'Work mode', topics: 'Topics (pillars)', audience: 'Audience', tone: 'Tone', style: 'Visual style', job_keywords: 'Job keywords', per_week: 'Posts per week', timezone: 'Timezone', voice: 'Voice', derived: 'Derived (used by the plugin; edit the fields above to change it)', ideas: 'Content ideas for your trade', proof: 'Facts that build credibility', notes: 'Notes',
    goals: { brand: 'personal brand', job: 'get a job', clients: 'get clients' }, modes: { remote: 'remote', onsite: 'on-site', hybrid: 'hybrid', any: 'any' }, levels: { entry: 'entry level', mid: 'mid level', senior: 'senior', lead: 'lead / manager', owner: 'self-employed / business owner' } },
};

/** profile.md from the fields: what the user said, then what the plugin derived from it. */
function profileMarkdown(p = {}) {
  const l = lang(p);
  const t = L[l];
  const d = deriveProfile(p);
  const v = (x) => (isEmpty(x) ? '-' : clean(x));
  const line = (k, val) => `- ${t[k]}: ${val}`;
  const lines = [`# ${t.title}`, ''];
  if (!isEmpty(p.name)) lines.push(line('name', clean(p.name)));
  lines.push(
    line('role', v(p.role)),
    line('sector', v(p.sector)),
    line('level', d.level ? t.levels[d.level] : v(p.level)),
    line('city', v(p.city)),
    line('country', v(p.country)),
    line('goal', t.goals[d.goal]),
    line('language', l === 'es' ? 'español' : (isEmpty(p.language) || /^en/i.test(clean(p.language)) ? 'english' : clean(p.language))),
    line('work_mode', t.modes[d.jobs.work_mode]),
    line('topics', d.pillars.join(', ')),
    line('audience', v(p.audience)),
    line('tone', d.tone),
    line('style', d.style),
    line('job_keywords', d.jobs.keywords.join(', ') || '-'),
    line('per_week', v(p.per_week)),
    line('timezone', v(p.timezone)),
    ...(['autopilot', 'veto', 'review'].includes(clean(p.approval)) ? [`- approval: ${clean(p.approval)}`] : []),
    line('voice', /pega|paste|sample|muestra/i.test(clean(p.voice)) ? 'samples' : /archiv|export|import/i.test(clean(p.voice)) ? 'archive' : 'auto'),
    '',
    `## ${t.derived}`,
    '',
    `- ${l === 'es' ? 'Familia de oficio' : 'Trade family'}: ${d.family_label} (${d.family})`,
    `- ${l === 'es' ? 'Estilo de los diseños' : 'Design style'}: ${d.style_description}`,
    `- ${t.proof}: ${d.proof}`,
    `- ${t.ideas}:`,
    ...d.content_ideas.map((x) => `  - ${x}`),
  );
  const extra = p.extra || [];
  if (extra.some((x) => x.trim())) lines.push('', `## ${t.notes}`, '', ...extra);
  return lines.join('\n') + '\n';
}

/** The profile in the data folder, parsed and derived ({ exists: false } when there is none). */
function loadProfile() {
  const f = store.file('profile.md');
  if (!fs.existsSync(f)) return { exists: false, fields: {}, derived: deriveProfile({}) };
  const fields = parseProfile(fs.readFileSync(f, 'utf8'));
  const { extra, ...rest } = fields;
  return { exists: true, file: f, fields: rest, derived: deriveProfile(fields) };
}

// ---- profile from a CV or LinkedIn's "Save to PDF" ------------------------------------
const COUNTRIES = ['Colombia', 'México', 'Mexico', 'Perú', 'Peru', 'Chile', 'Argentina', 'Ecuador', 'Venezuela', 'Bolivia', 'Paraguay', 'Uruguay', 'España', 'Spain', 'Costa Rica', 'Panamá', 'Panama', 'Guatemala', 'Honduras', 'El Salvador', 'Nicaragua', 'República Dominicana', 'Dominican Republic', 'Puerto Rico', 'Cuba', 'Estados Unidos', 'United States', 'Canadá', 'Canada', 'Brasil', 'Brazil', 'Reino Unido', 'United Kingdom', 'Alemania', 'Germany', 'Francia', 'France', 'Italia', 'Italy', 'Portugal', 'Australia', 'Irlanda', 'Ireland', 'Países Bajos', 'Netherlands'];
const MONTHS = 'enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre|ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic|january|february|march|april|june|july|august|september|october|november|december|jan|aug|dec';
const DATE_RANGE = new RegExp(`\\b((?:19|20)\\d{2})\\s*[-–—]\\s*(?:(?:${MONTHS})\\.?\\s+(?:de\\s+)?)?((?:19|20)\\d{2}|present[e]?|actual(?:idad|mente)?|hoy|now|current|la fecha)\\b`, 'i');
const NOISE = /@|https?:|www\.|linkedin\.com|\+?\d[\d\s().-]{7,}|^(contactar|contact|aptitudes|top skills|languages|idiomas|certific|resumen|summary|extracto|experiencia|experience|educaci[oó]n|education|page \d|p[aá]gina \d)/i;

/**
 * Guess the professional profile from the text of a CV or a LinkedIn profile PDF. Returns
 * { fields, family, found, missing, evidence }: only what the text shows; ask the rest.
 */
function profileFromText(text, { now = new Date() } = {}) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const fields = {};
  const evidence = {};
  // Name: a short line of capitalised words near the top.
  const nameLine = lines.slice(0, 8).find((l) => !NOISE.test(l) && /^[A-ZÁÉÍÓÚÑ][a-záéíóúñü]+(\s+(de|del|la|y|[A-ZÁÉÍÓÚÑ][a-záéíóúñü.]+)){1,5}$/.test(l) && FAMILIES.every((f) => !f.match.test(l)));
  if (nameLine) fields.name = nameLine;
  // Role: the first line near the top that names a trade (the CV title or LinkedIn headline).
  const head = lines.slice(0, 15).filter((l) => !NOISE.test(l) && l !== nameLine && l.length <= 120);
  let roleLine = head.find((l) => detectFamily(l).id !== 'general');
  // Experience titles: the line with a date range, or the one just before it.
  const titles = [];
  let earliest = null;
  lines.forEach((l, i) => {
    const m = l.match(DATE_RANGE);
    if (!m) return;
    earliest = Math.min(earliest || 9999, Number(m[1]));
    const own = l.split(/\s[—–-]\s|\(|\b(?:19|20)\d{2}\b|\b(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|january|february|march|april|may|june|july|august|september|october|november|december)\b/i)[0].trim();
    const t = own.length >= 3 && /[a-záéíóúñ]{3}/i.test(own) ? own : lines[i - 1];
    if (t && !NOISE.test(t) && t.length <= 80 && !titles.includes(t)) titles.push(t);
  });
  if (!roleLine && titles.length) roleLine = titles[0];
  if (roleLine) {
    const parts = roleLine.split(/\s*[|·•]\s*|\s[—–-]\s/).filter(Boolean);
    fields.role = (parts.find((x) => detectFamily(x).id !== 'general') || parts[0]).trim();
    evidence.role = roleLine;
  }
  const fam = detectFamily(fields.role, titles.join(' · '));
  // Place: "City, Region, Country" or "City, Country".
  const cre = new RegExp(`(?:^|[·|,;]\\s*)([A-ZÁÉÍÓÚÑ][\\wáéíóúñü .'-]{1,40}?)(?:,\\s*[\\wáéíóúñü .'-]{2,40})?,\\s*(${COUNTRIES.map((c) => c.replace(/ /g, '\\s+')).join('|')})\\b`, 'i');
  for (const l of lines.slice(0, 40)) {
    const m = l.match(cre);
    if (m) { fields.city = m[1].trim(); fields.country = m[2].trim(); evidence.place = l; break; }
  }
  if (!fields.country) {
    const c = COUNTRIES.find((x) => new RegExp(`\\b${x}\\b`, 'i').test(lines.slice(0, 40).join(' ')));
    if (c) fields.country = c;
  }
  // Level: years since the first job, or a lead title.
  if (earliest && earliest < 9999) {
    const years = now.getFullYear() - earliest;
    fields.level = /jefe|gerente|director|coordinador|l[ií]der|head|manager|lead/i.test(fields.role || '') ? 'lead' : years < 2 ? 'entry' : years < 8 ? 'mid' : 'senior';
    evidence.level = `${years} years since ${earliest}`;
  }
  // Job keywords: the role plus other titles of the same trade.
  const same = titles.filter((t) => detectFamily(t).id === fam.id && fold(t) !== fold(fields.role || ''));
  if (fields.role) fields.job_keywords = [primaryTitle(fields.role), ...same.map(primaryTitle)].filter((x, i, a) => x && a.findIndex((y) => fold(y) === fold(x)) === i).slice(0, 4).join(', ');
  if (/\b(remoto|remote|teletrabajo|home office)\b/i.test(text)) evidence.mentions_remote = true;
  const found = Object.keys(fields);
  const missing = ['role', 'city', 'country'].filter((k) => !fields[k]).concat(['goal', 'work_mode']);
  return { fields, family: fam.id, found, missing, evidence, experience_titles: titles.slice(0, 8) };
}

/** profileFromText on a file: .pdf (text extracted here), .txt or .md. */
function profileFromFile(file) {
  const raw = /\.pdf$/i.test(file) ? require('./pdftext').pdfText(file).text : fs.readFileSync(file, 'utf8');
  if (raw.replace(/\s/g, '').length < 40) {
    const e = new Error('Could not read text from this file (it may be a scanned picture). Read it yourself or ask the user to paste the text.');
    e.code = 'NO_TEXT';
    throw e;
  }
  return { ...profileFromText(raw), chars: raw.length };
}

// ---- profile optimised once: headline, About and banner text for the trade -----------------
const cap = (x) => { const s = clean(x); return s ? s[0].toUpperCase() + s.slice(1) : s; };

/** Suggested headline (3 options), About and banner text from the profile. A draft to polish once. */
function suggestLinkedInProfile(p = loadProfile()) {
  const f = p.fields || {};
  const d = p.derived || deriveProfile(f);
  const es = d.language === 'es';
  const role = cap(primaryTitle(f.role) || (es ? 'Profesional' : 'Professional'));
  const place = [f.city, f.country].filter((x) => !isEmpty(x)).join(', ');
  const pill = d.pillars.slice(0, 3);
  const goalLine = {
    job: es ? 'Abierta/o a nuevas oportunidades' : 'Open to new opportunities',
    clients: es ? 'Proyectos y asesoría' : 'Projects and advice',
    brand: es ? 'Comparto lo que aprendo en mi oficio' : 'Sharing what I learn in my trade',
  }[d.goal];
  const headlines = [
    `${role} | ${cap(pill[0] || d.family_label)} | ${goalLine}`,
    `${role}${place ? (es ? ` en ${place}` : ` in ${place}`) : ''} · ${cap(pill[1] || pill[0] || d.family_label)}`,
    `${role} — ${pill.slice(0, 2).map(cap).join(' · ')}`,
  ].map((h) => h.slice(0, 220));
  const about = es
    ? [`Soy ${role.toLowerCase()}${place ? ` en ${place}` : ''}. ${cap(d.tone)}: así trabajo y así escribo.`,
      `Aquí comparto ${pill.join(', ')}. Todo con datos reales de mi trabajo: ${d.proof}.`,
      d.goal === 'job' ? 'Busco mi siguiente reto. Si tu equipo necesita a alguien así, escríbeme.' : d.goal === 'clients' ? 'Si necesitas ayuda con esto, escríbeme y te cuento cómo trabajo.' : 'Si te sirve, sígueme y conversemos en los comentarios.']
    : [`I am a ${role.toLowerCase()}${place ? ` in ${place}` : ''}. ${cap(d.tone)}: that is how I work and how I write.`,
      `Here I share ${pill.join(', ')}, always with real facts from my work: ${d.proof}.`,
      d.goal === 'job' ? 'I am looking for my next challenge. If your team needs someone like this, message me.' : d.goal === 'clients' ? 'If you need help with this, message me and I will tell you how I work.' : 'If it helps, follow me and let us talk in the comments.'];
  const banner = es ? `${role} · ${cap(pill[0] || '')}${d.goal === 'job' ? ' · Disponible' : ''}` : `${role} · ${cap(pill[0] || '')}${d.goal === 'job' ? ' · Available' : ''}`;
  return { headlines, about: about.join('\n\n'), banner, style: d.style };
}

/** data/PERFIL-SUGERIDO.md, written once (never overwritten: the user or the writer may polish it). */
function ensureProfileSuggestion() {
  const f = store.file('PERFIL-SUGERIDO.md');
  const p = loadProfile();
  if (fs.existsSync(f) || !p.exists || isEmpty(p.fields.role)) return { created: false, file: fs.existsSync(f) ? f : null };
  const s = suggestLinkedInProfile(p);
  const es = p.derived.language === 'es';
  fs.writeFileSync(f, [
    es ? '# Tu perfil de LinkedIn, optimizado para tu oficio (sugerencia, una sola vez)' : '# Your LinkedIn profile, optimised for your trade (a suggestion, only once)',
    '',
    es ? 'Cópialo si te gusta (LinkedIn → tu perfil → editar). El plugin no vuelve a insistir.' : 'Copy it if you like it (LinkedIn → your profile → edit). The plugin will not insist.',
    '',
    es ? '## Titular (elige uno)' : '## Headline (pick one)', '', ...s.headlines.map((h) => `- ${h}`), '',
    es ? '## Acerca de' : '## About', '', s.about, '',
    es ? '## Texto del banner' : '## Banner text', '', s.banner, '',
    es ? `Diseño del banner: el mismo estilo de tus posts (${s.style}).` : `Banner design: the same style as your posts (${s.style}).`, '',
  ].join('\n'));
  return { created: true, file: f };
}

/** Update some fields of profile.md (others are kept) and rewrite it with the derived part. */
function saveProfile(patch = {}) {
  const f = store.file('profile.md');
  const current = fs.existsSync(f) ? parseProfile(fs.readFileSync(f, 'utf8')) : { extra: [] };
  const next = { ...current };
  for (const [k, val] of Object.entries(patch)) if (val !== undefined && val !== null && clean(val) !== '') next[k] = val;
  fs.writeFileSync(f, profileMarkdown(next));
  return loadProfile();
}

module.exports = { suggestLinkedInProfile, ensureProfileSuggestion, profileFromText, profileFromFile, FAMILIES, GENERAL, STYLES, STYLE_INFO, GOALS, WORK_MODES, LEVELS, detectFamily, deriveProfile, parseProfile, profileMarkdown, loadProfile, saveProfile, primaryTitle, normWorkMode, normGoal, normLevel, normStyle };
