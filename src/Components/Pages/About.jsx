import React from "react";
import { Link } from "react-router-dom";
import ContactSection from "../HomePage/Contact";
import "./About.css";

const ABOUT_IMG =
  "https://img.freepik.com/free-photo/hands-unrecognizable-female-doctor-writing-form-typing-laptop-keyboard_1098-20374.jpg?w=740";

const PRINCIPLES = [
  ["Real times, not a call-back", "Every doctor's calendar is on the site. What you see as free is free, and booking it confirms it."],
  ["The fee up front", "Each doctor's fee is on their page before you book. No registration charge, no surprises at the desk."],
  ["Time with the doctor", "Slots are long enough to talk properly. If you need more, the doctor will book a follow-up with you."],
  ["Your records stay yours", "Prescriptions, notes and reports are on your account. Download them, or delete your account, whenever you like."],
];

const About = () => (
  <main className="about__page">
    <section className="about__intro-section">
      <div>
        <h1 className="about__title">About the clinic</h1>
        <div className="about__intro">
          <p>
            Health Connect is a small multi-speciality clinic on MG Road, Pune. Our doctors cover general medicine, cardiology,
            dentistry, eye care, neurology and vaccinations.
          </p>
          <p>
            We built this site because booking a doctor shouldn't mean calling reception three times. You pick a doctor, see when
            they're actually free, and book it, at the clinic or on video.
          </p>
        </div>
        <div className="about__actions">
          <Link to="/doctors" className="button-primary">
            See our doctors
          </Link>
          <Link to="/join-as-doctor" className="about__join-link">
            Work with us
          </Link>
        </div>
      </div>
      <img src={ABOUT_IMG} alt="A doctor writing up notes at her desk" className="about__photo" />
    </section>

    <section className="about__how-section">
      <div className="about__how-grid">
        <h2 className="section-title">How we try to run things</h2>
        <dl className="about__how-list">
          {PRINCIPLES.map(([title, text]) => (
            <div key={title} className="about__how-item">
              <dt className="strong-text">{title}</dt>
              <dd className="about__how-text">{text}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>

    <ContactSection />
  </main>
);

export default About;
