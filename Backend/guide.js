// The built-in symptom guide behind "Help me choose". It matches words in the patient's
// message to a department, with no AI and no login. Used when the AI assistant is off,
// busy or failing, and for visitors who aren't logged in. It never diagnoses.

const FALLBACK = "General Physician";

// [department, pattern, weight]. The highest total wins; on a tie the earlier department wins.
const RULES = [
  ["Vaccination", /vaccin\w*|immuni[sz]\w*|booster|(flu|tetanus|hpv|covid) (shot|jab|injection)/gi, 4],
  ["Dentistry", /tooth\s?ache|\btooth\b|\bteeth\b|\bgums?\b|\bdent(al|ist)\b|cavity|cavities|\bbraces\b|root canal/gi, 3],
  ["Ophthalmology", /\beye(s|sight|lids?)?\b|(blurr?y|blurred|double) vision|\bvision\b|spectacles|\bglasses\b|cataract/gi, 3],
  ["Cardiology", /\bheart\b(?!\s*burn)|heartbeat|palpitations?|blood pressure|\bbp\b|cholesterol|hypertension/gi, 3],
  ["Neurology", /migraines?|\bnumb(ness)?\b|tingling|tremors?|vertigo|memory (loss|problems?)|epilepsy/gi, 3],
  ["Neurology", /head\s?aches?|dizz(y|iness)/gi, 1],
  [
    FALLBACK,
    /fever|cough\w*|\bcold\b|\bflu\b|sore throat|\bthroat\b|stomach\w*|vomit\w*|nausea|diarrh\w+|constipat\w+|heart\s?burn|acidity|\brash\w*|itch\w*|\bskin\b|\bears?\b|earache|back ?(pain|ache)|joint|knee|tired\w*|fatigue|weight|diabet\w+|blood sugar|infection|urin\w+|check-?up|allerg\w+|body ache|pregnan\w+/gi,
    2,
  ],
];

const URGENT = /high fever|very high|severe|unbearable|sudden(ly)?|getting worse|worse (every|by the)|\bblood\b(?! (pressure|sugar|test))|dehydrat|can'?t (sleep|eat|drink|walk|see)|swollen (face|jaw)|(baby|infant|newborn|months?[- ]old).*fever|fever.*(baby|infant|newborn|months?[- ]old)/i;
const ROUTINE = /check-?up|vaccin|immuni[sz]|booster|\b(shot|jab)\b|cleaning|whitening|new glasses|eye test|follow-?up|second opinion|for (months|years)/i;

const ADVICE = {
  urgent: "Try to be seen within 24 hours. If you can't get a time that soon, go to a walk-in clinic or hospital instead of waiting.",
  soon: "Book a time in the next few days. If it gets worse before then, don't wait for the appointment.",
  routine: "There's no rush. Pick any time that suits you.",
};
const TELL_DOCTOR = "Tell the doctor when it started, what makes it better or worse, and any medicines you take.";

function score(text) {
  const byDept = new Map();
  for (const [dept, re, weight] of RULES) {
    const words = [...new Set((text.match(re) || []).map((w) => w.toLowerCase()))];
    if (!words.length) continue;
    const entry = byDept.get(dept) || { dept, points: 0, words: [] };
    entry.points += weight * words.length;
    entry.words.push(...words);
    byDept.set(dept, entry);
  }
  return [...byDept.values()].sort((a, b) => b.points - a.points)[0] || null;
}

// texts: the patient's messages, oldest first. departments: [{ title }].
export function guideTo(texts, departments) {
  const all = texts.join("\n").replace(/[‘’ʼ´`]/g, "'"); // phones type a curly apostrophe
  // The newest message decides; earlier ones only help when it names nothing we know.
  const best = score(texts.at(-1) || "") || score(all);
  const find = (title) => departments.find((d) => d.title.toLowerCase() === title.toLowerCase())?.title;
  const matched = best && find(best.dept);
  const department = matched || find(FALLBACK) || null;
  const urgency = URGENT.test(all) ? "urgent" : ROUTINE.test(all) ? "routine" : "soon";
  const words = matched ? best.words.slice(0, 3).map((w) => `"${w}"`).join(", ") : "";
  return {
    urgency,
    department,
    summary: matched
      ? `You mentioned ${words}, so ${department} is a good place to start.`
      : department
        ? `We couldn't match that to one specialty. A ${department} can examine you and refer you on if needed.`
        : "We couldn't match that to a department. Browse all doctors to choose one.",
    advice: `${ADVICE[urgency]} ${urgency === "routine" ? "" : TELL_DOCTOR}`.trim(),
    follow_up_question: matched ? null : "Where in your body is the problem, and how long have you had it?",
  };
}
