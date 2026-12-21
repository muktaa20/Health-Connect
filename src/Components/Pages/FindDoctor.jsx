import React, { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, Clock, Phone, Star } from "lucide-react";
import { API_URL } from "../../config";
import LoginPrompt from "../Common/LoginPrompt";
import { Loading } from "../Common/States";
import "./FindDoctor.css";

const URGENCY = {
  urgent: ["See a doctor within 24 hours", "text-brand"],
  soon: ["See a doctor in the next few days", "find-doctor__urgency--soon"],
  routine: ["A regular appointment is fine", "find-doctor__urgency--routine"],
};

// Shortcuts for people who'd rather tap than type. The second part is what gets sent.
const AREAS = [
  ["Fever, cough or stomach", "I have a fever, cough or stomach problem"],
  ["Teeth or gums", "I have a problem with my teeth or gums"],
  ["Eyes or vision", "I have a problem with my eyes or vision"],
  ["Heart or blood pressure", "I'd like my heart or blood pressure checked"],
  ["Migraine, tingling or vertigo", "I get migraine, tingling or vertigo"],
  ["Vaccines", "I need a vaccine"],
];

function formatNext(next) {
  if (!next) return "No open slots in 2 weeks";
  const d = new Date(`${next.date}T${next.time}`);
  const time = d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (d.toDateString() === new Date().toDateString()) return `Today, ${time}`;
  if (d.toDateString() === tomorrow.toDateString()) return `Tomorrow, ${time}`;
  return `${d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}, ${time}`;
}

// "Help me choose": describe the problem, get a department and the doctors free soonest.
const FindDoctor = () => {
  const [params, setParams] = useSearchParams();
  const [aiOn, setAiOn] = useState(false);
  const [chat, setChat] = useState([]); // { role: "user" | "assistant", content, result? }
  const [pending, setPending] = useState(""); // the message being answered
  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  const autoAsked = useRef(false);
  const latestRef = useRef(null);
  const inputRef = useRef(null);
  const started = chat.length > 0 || Boolean(pending);

  useEffect(() => {
    fetch(`${API_URL}/assistant/status`)
      .then((r) => r.json())
      .then((d) => setAiOn(d.enabled && Boolean(localStorage.getItem("token"))))
      .catch(() => {});
  }, []);

  // Bring the newest question to the top, so its answer is read from the start.
  useEffect(() => {
    if (chat.length > 2 || (chat.length && pending)) latestRef.current?.scrollIntoView({ block: "start" });
  }, [chat, pending]);

  const ask = async (text) => {
    const content = text.trim();
    if (!content || pending) return;
    const next = [...chat, { role: "user", content }];
    setError("");
    setInput("");
    setPending(content);
    const token = localStorage.getItem("token");
    try {
      const res = await fetch(`${API_URL}/assistant`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
        // Earlier replies go back as text, so a follow-up answer keeps its context.
        body: JSON.stringify({ messages: next.map((m) => ({ role: m.role, content: m.content })) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail);
      const reply = [data.summary, data.advice, data.follow_up_question].filter(Boolean).join("\n\n");
      setChat([...next, { role: "assistant", content: reply, result: data }]);
    } catch (e) {
      setError(e instanceof TypeError ? "We couldn't reach the server. Please try again." : e.message || "Something went wrong. Please try again.");
      setInput(content); // so it can be sent again
    } finally {
      setPending("");
    }
  };

  // Arriving from the home page search box: answer straight away.
  useEffect(() => {
    const q = params.get("q");
    if (q && !autoAsked.current) {
      autoAsked.current = true;
      ask(q);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startOver = () => {
    setChat([]);
    setError("");
    setInput("");
    setParams({}, { replace: true });
    window.scrollTo(0, 0);
    inputRef.current?.focus({ preventScroll: true });
  };

  // Pair each question with its answer.
  const turns = [];
  for (let i = 0; i < chat.length; i += 2) turns.push({ question: chat[i].content, result: chat[i + 1].result });
  if (pending) turns.push({ question: pending, result: null });
  const followUp = !pending && turns.at(-1)?.result?.follow_up_question;

  return (
    <div className="page-narrow">
      <h1 className="page-title">Which doctor should I see?</h1>
      <p className="intro-text">Tell us what's wrong. We'll suggest a department and show who's free soonest.</p>

      <p className="find-doctor__emergency">
        <strong className="text-brand">Is it an emergency?</strong> For chest pain, trouble breathing, signs of a stroke, heavy bleeding or thoughts of self-harm, call{" "}
        <a href="tel:112" className="find-doctor__emergency-link">112</a> now.
      </p>

      <div aria-live="polite">
        {turns.map((t, i) => (
          <section key={i} ref={i === turns.length - 1 ? latestRef : null} className="find-doctor__result">
            <p className="small-muted">You said</p>
            <p className="find-doctor__question">{t.question}</p>
            {t.result ? <Answer result={t.result} /> : <Loading label="Finding the right doctor…" />}
          </section>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(input);
        }}
        className="find-doctor__form"
      >
        <label htmlFor="symptoms" className="find-doctor__label">
          {followUp || (started ? "Anything to add?" : "What's the problem?")}
        </label>
        <textarea
          id="symptoms"
          ref={inputRef}
          rows={started ? 2 : 3}
          maxLength={1000}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              ask(input);
            }
          }}
          placeholder={started ? "" : "Sore throat since Monday, slight fever"}
          className="find-doctor__textarea"
        />
        {error && <p role="alert" className="find-doctor__error">{error}</p>}
        <div className="find-doctor__form-actions">
          <button type="submit" disabled={Boolean(pending) || !input.trim()} className="button-primary-submit">
            {started ? "Update suggestion" : "Suggest a doctor"}
          </button>
          {chat.length > 0 && !pending && (
            <button type="button" onClick={startOver} className="find-doctor__start-over-button">
              Start over
            </button>
          )}
        </div>
      </form>

      {!started && (
        <section className="find-doctor__common-problems">
          <h2 className="subsection-title">Or pick the closest match</h2>
          <ul className="find-doctor__problem-list">
            {AREAS.map(([label, text]) => (
              <li key={label} className="find-doctor__row">
                <button type="button" onClick={() => ask(text)} className="find-doctor__problem-button">
                  {label}
                  <ArrowRight size={16} className="find-doctor__problem-arrow" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="find-doctor__disclaimer">
        {aiOn ? "Suggestions come from AI (Claude by Anthropic)." : "Suggestions are based on the words you use."} This isn't a diagnosis or a substitute for a doctor's advice.
      </p>
    </div>
  );
};

const Answer = ({ result }) => {
  if (result.urgency === "emergency")
    return (
      <div role="alert" className="find-doctor__urgent">
        <p className="find-doctor__urgent-title">Get help now</p>
        <p className="find-doctor__urgent-advice">{result.advice}</p>
        <a href="tel:112" className="find-doctor__urgent-call-link">
          <Phone size={16} /> Call 112
        </a>
      </div>
    );

  const [label, color] = URGENCY[result.urgency] || URGENCY.routine;
  const doctors = result.doctors || [];
  return (
    <div className="find-doctor__suggestion">
      {result.department && <h2 className="section-title">{result.department}</h2>}
      <p className={`find-doctor__urgency-label ${color}`}>{label}</p>
      {result.summary && <p className="find-doctor__summary">{result.summary}</p>}
      {result.advice && <p className="find-doctor__advice">{result.advice}</p>}

      {doctors.length > 0 && (
        <ul className="find-doctor__doctors">
          {doctors.map((d) => (
            <li key={d.id} className="find-doctor__row">
              <Link to={`/appointment/${d.id}`} className="find-doctor__doctor-link">
                <img src={d.image} alt="" className="find-doctor__doctor-photo" />
                <div className="find-doctor__doctor-details">
                  <p className="find-doctor__name-text">{d.name}</p>
                  <p className="medium-soft">
                    {d.degree && <>{d.degree} · </>}
                    {d.offers_video ? "Clinic or video" : "Clinic only"}
                    {d.rating != null && (
                      <span className="find-doctor__doctor-rating">
                        {" "}· <Star size={13} className="find-doctor__star-icon" /> {d.rating}
                      </span>
                    )}
                  </p>
                </div>
                {!d.locked && <div className="find-doctor__doctor-booking">
                  <p className="strong-number">₹{d.fees}</p>
                  <p className={`find-doctor__doctor-next-slot ${d.next_available ? "text-body" : "text-muted"}`}>
                    <Clock size={13} /> {formatNext(d.next_available)}
                  </p>
                </div>}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {doctors[0]?.locked && (
        <LoginPrompt title="See fees and free times" className="find-doctor__login-prompt">Log in or sign up free to book one of these doctors.</LoginPrompt>
      )}
      <Link
        to={result.department ? `/doctor/${encodeURIComponent(result.department.toLowerCase())}` : "/doctors"}
        className="find-doctor__department-link"
      >
        {result.department ? `All ${result.department} doctors` : "Browse all doctors"}
      </Link>
    </div>
  );
};

export default FindDoctor;
