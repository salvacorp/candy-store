// Niche-validation survey (ATS-113), from the doc "Encuesta de validación de
// nicho, Candy Store" of 2026-12-22. Shared by the page (js/survey.js) and the
// Pages Function (functions/api/survey.js).
//
// Question and option ids are a contract with administration-service
// (src/shared/schemas/SurveyResponse.ts), which decides what may be stored.
// Change an id or add an option on both sides, and bump SURVEY_VERSION when the
// wording changes, so answers are never mixed across versions. Each answer is
// stored with the SURVEY_VERSION of the page that showed it (ATS-162), so the
// backend must accept a new version before this file ships it.

export const SURVEY_VERSION = "2026-12-22";

export const INTRO =
  "Hola. Estamos investigando cómo se manejan hoy los procesos de selección en agencias, pymes y recruiters independientes. Son 12 preguntas cortas, te lleva unos 5 minutos. No vendemos nada en esta encuesta y tus respuestas son anónimas, salvo que al final quieras dejarnos un contacto.";

// kind: single (one tap advances), multi (checkboxes + "Seguir", optional max),
// open (free text, may be skipped). detail: an option that asks for text.
export const QUESTIONS = [
  {
    n: 1,
    kind: "single",
    title: "¿Cuál de estas opciones te describe mejor?",
    options: [
      { id: "agency", label: "Trabajo en una agencia o consultora de reclutamiento" },
      { id: "freelance", label: "Soy recruiter freelance o independiente" },
      { id: "sme_hr", label: "Hago selección o RRHH dentro de una pyme (hasta unas 200 personas)" },
      { id: "enterprise", label: "Hago selección en una empresa grande" },
      { id: "other", label: "Otro", detail: "¿Cuál?" },
    ],
  },
  {
    n: 2,
    kind: "single",
    title: "En un mes típico, ¿cuántas búsquedas abiertas manejás vos o tu equipo?",
    options: [
      { id: "1_3", label: "1 a 3" },
      { id: "4_10", label: "4 a 10" },
      { id: "11_25", label: "11 a 25" },
      { id: "25_plus", label: "Más de 25" },
    ],
  },
  {
    n: 3,
    kind: "single",
    title: "¿Cuántas personas participan en la selección en tu equipo, contándote a vos?",
    options: [
      { id: "solo", label: "Solo yo" },
      { id: "2_3", label: "2 o 3" },
      { id: "4_10", label: "4 a 10" },
      { id: "10_plus", label: "Más de 10" },
    ],
  },
  {
    n: 4,
    kind: "multi",
    title: "¿Con qué hacés hoy el seguimiento de candidatos?",
    hint: "Podés marcar varias.",
    options: [
      { id: "sheets", label: "Excel o Google Sheets" },
      { id: "email_folders", label: "Mail y carpetas" },
      { id: "linkedin_paid", label: "LinkedIn Recruiter u otro plan pago de LinkedIn" },
      { id: "ats", label: "Un ATS o software de selección", detail: "¿Cuál?" },
      { id: "notion_trello", label: "Notion, Trello o similar" },
      { id: "in_house", label: "Una herramienta propia o armada a medida" },
      { id: "other", label: "Otro", detail: "¿Cuál?" },
    ],
  },
  {
    n: 5,
    kind: "multi",
    max: 2,
    title: "¿Qué parte del proceso te come más tiempo hoy?",
    hint: "Elegí hasta 2.",
    options: [
      { id: "sourcing", label: "Encontrar candidatos (búsqueda activa, sourcing)" },
      { id: "job_boards", label: "Publicar la búsqueda en varios portales" },
      { id: "cv_screening", label: "Leer y filtrar CVs" },
      { id: "scheduling", label: "Coordinar entrevistas" },
      { id: "candidate_updates", label: "Avisarles a los candidatos cómo sigue su proceso" },
      { id: "client_reporting", label: "Reportarle al cliente o al responsable del puesto" },
      { id: "candidate_records", label: "Tener ordenada la información de cada candidato" },
    ],
  },
  {
    n: 6,
    kind: "open",
    title: "Pensá en la última búsqueda que cerraste. ¿Qué fue lo que más te trabó o te hizo perder tiempo?",
  },
  {
    n: 7,
    kind: "single",
    title: "En total, ¿cuánto gastan hoy por mes en herramientas de selección?",
    hint: "Portales de empleo, LinkedIn, ATS, etc.",
    options: [
      { id: "none", label: "Nada, uso todo gratis" },
      { id: "lt_50", label: "Menos de USD 50 (o su equivalente en pesos)" },
      { id: "50_150", label: "USD 50 a 150" },
      { id: "150_500", label: "USD 150 a 500" },
      { id: "gt_500", label: "Más de USD 500" },
      { id: "unknown", label: "No sé" },
    ],
  },
  {
    n: 8,
    kind: "single",
    title: "¿Quién decide y paga esas herramientas?",
    options: [
      { id: "me", label: "Yo" },
      { id: "owner_boss", label: "El dueño o un jefe" },
      { id: "client", label: "El cliente" },
      { id: "nobody", label: "No pagamos ninguna" },
      { id: "other", label: "Otro", detail: "¿Quién?" },
    ],
  },
  {
    n: 9,
    kind: "single",
    title: "¿Usás o usaste alguna vez un ATS o software de selección?",
    options: [
      { id: "still_using", label: "Sí, lo uso hoy" },
      { id: "yes_dropped", label: "Lo usé pero lo dejé", detail: "¿Cuál y por qué lo dejaste?" },
      { id: "never", label: "Nunca usé uno" },
    ],
  },
  {
    n: 10,
    kind: "single",
    title: "En los últimos 6 meses, ¿buscaste o probaste otra forma de manejar tus procesos de selección?",
    options: [
      { id: "yes_switched", label: "Sí, y cambié" },
      { id: "yes_no_switch", label: "Sí, pero no cambié" },
      { id: "no", label: "No" },
    ],
  },
  {
    n: 11,
    kind: "open",
    title: "Si pudieras arreglar una sola cosa de cómo trabajás hoy en selección, ¿cuál sería?",
  },
  {
    n: 12,
    kind: "single",
    title: "¿Te podemos escribir para una charla corta de 15 minutos sobre esto?",
    options: [
      {
        id: "yes",
        label: "Sí",
        detail: "Tu nombre y mail o WhatsApp",
        note: "Lo usamos solo para escribirte por esta charla.",
      },
      { id: "no", label: "No, gracias" },
    ],
  },
];

export const LIMITS = { detail: 500, open: 2000, contact: 200 };

// Channel from ?c= (one link per channel, see the doc). Anything not matching
// falls back to "directo" so a typo never rejects a whole survey.
export function normalizeChannel(raw) {
  const c = String(raw ?? "").trim().toLowerCase();
  return /^[a-z0-9-]{1,40}$/.test(c) ? c : "directo";
}
