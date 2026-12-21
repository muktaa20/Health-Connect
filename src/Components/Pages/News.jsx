import React from "react";
import { Link } from "react-router-dom";
import "./News.css";

// Clinic notices. Each one describes something that really works on the site,
// with a link to it. Newest first; add new notices at the top.
const NOTICES = [
  {
    date: "2026-12-15",
    tag: "New",
    title: "Pay online when you book",
    body: "You can now pay the consultation fee by UPI, card or net banking while booking. Paying at the desk still works as before. Cancel at least 4 hours ahead and an online payment is refunded in full.",
    link: ["/doctors", "Book a visit"],
  },
  {
    date: "2026-12-08",
    tag: "New",
    title: "Not sure which doctor to see?",
    body: "Describe what's wrong in a sentence or two and we'll suggest a department and the doctors who are free soonest. It isn't a diagnosis, and if anything sounds urgent it will tell you to call 112.",
    link: ["/find-doctor", "Try it"],
  },
  {
    date: "2026-11-24",
    tag: "Service",
    title: "Prescriptions now come to your account",
    body: "After your visit, the doctor's prescription and notes appear under My appointments. Print it, or show it on your phone at any pharmacy.",
    link: ["/appointments", "My appointments"],
  },
  {
    date: "2026-11-10",
    tag: "Service",
    title: "Book for your parents or children",
    body: "Add family members to your profile once, then choose who the appointment is for when you book. Reminders come to you.",
    link: ["/profile", "Add family members"],
  },
  {
    date: "2026-10-28",
    tag: "Service",
    title: "Waitlist for fully booked days",
    body: "If a doctor has no free times on the day you want, join the waitlist. We'll email you the moment someone cancels.",
    link: ["/doctors", "Find a doctor"],
  },
  {
    date: "2026-10-12",
    tag: "Clinic",
    title: "Video visits with most of our doctors",
    body: "Choose 'Video call' when booking. The join link appears in your appointment 10 minutes before the start; a phone with a camera is enough.",
    link: ["/doctors", "See who offers video"],
  },
  {
    date: "2026-09-30",
    tag: "Clinic",
    title: "Keep your old reports in one place",
    body: "Upload previous prescriptions, scans and lab reports to My records before your visit, so the doctor can read them beforehand.",
    link: ["/records", "My records"],
  },
];

const fmt = (iso) => new Date(`${iso}T00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });

const News = () => (
  <div className="page-narrow">
    <h1 className="page-title">Clinic news</h1>
    <p className="intro-text">Changes at the clinic and on the site, newest first.</p>

    <ol className="news__list">
      {NOTICES.map((n) => (
        <li key={n.title} className="news__item">
          <div className="small-muted">
            <time dateTime={n.date}>{fmt(n.date)}</time>
            <span className={`news__tag ${n.tag === "New" ? "text-brand" : "text-muted"}`}>
              {n.tag}
            </span>
          </div>
          <article>
            <h2 className="subsection-title">{n.title}</h2>
            <p className="news__item-text">{n.body}</p>
            <Link
              to={n.link[0]}
              className="news__item-link"
            >
              {n.link[1]}
            </Link>
          </article>
        </li>
      ))}
    </ol>
  </div>
);

export default News;
