import React from "react";
import { Link } from "react-router-dom";
import { Stethoscope } from "lucide-react";
import "./Footer.css";

const COLUMNS = [
  {
    title: "For patients",
    links: [
      ["Find a doctor", "/doctors"],
      ["Not sure who to see?", "/find-doctor"],
      ["Departments", "/department"],
      ["My appointments", "/appointments"],
      ["Medical records", "/records"],
    ],
  },
  {
    title: "Company",
    links: [
      ["About us", "/about"],
      ["Clinic news", "/news"],
      ["Contact", "/contact"],
      ["Join as a doctor", "/join-as-doctor"],
    ],
  },
];

const Footer = () => (
  <footer className="footer__footer">
    <div className="footer__columns">
      <div>
        <Link to="/" className="footer__logo">
          <Stethoscope className="text-accent" size={20} /> Health Connect
        </Link>
        <p className="footer__tagline">A small multi-speciality clinic on MG Road. Book a visit online, or call reception.</p>
        <p className="footer__emergency">
          Emergency? <a href="tel:112" className="footer__emergency-link">Call 112</a>
        </p>
      </div>

      {COLUMNS.map((col) => (
        <nav key={col.title} aria-label={col.title}>
          <h3 className="footer__column-heading">{col.title}</h3>
          <ul className="footer__links">
            {col.links.map(([label, to]) => (
              <li key={to}>
                <Link to={to} className="footer__nav-link">{label}</Link>
              </li>
            ))}
          </ul>
        </nav>
      ))}

      <div>
        <h3 className="footer__column-heading">Contact us</h3>
        <ul className="footer__contact-list">
          <li>Health Connect Clinic<br />MG Road, Pune</li>
          <li><a href="tel:+919876543210" className="footer__contact-link">+91 98765 43210</a></li>
          <li><a href="mailto:support@healthconnect.in" className="footer__email-link">support@healthconnect.in</a></li>
          <li>Mon–Sat, 9 am – 7 pm</li>
        </ul>
      </div>
    </div>
    <div className="footer__bottom">
      <div className="footer__bottom-row">
        <p>© {new Date().getFullYear()} Health Connect. All rights reserved.</p>
        <p>Health Connect doesn't replace emergency care or your doctor's advice.</p>
      </div>
    </div>
  </footer>
);

export default Footer;
