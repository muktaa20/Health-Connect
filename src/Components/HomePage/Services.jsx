import React from "react";
import { Link } from "react-router-dom";
import "./Services.css";

// A plain row of the main ways in, under the hero. Emergency is set apart on purpose.
const ServicesSection = () => (
  <section className="home-services__section">
    <div className="home-services__row">
      <nav aria-label="Quick links" className="home-services__links">
        <Link to="/doctors" className="home-services__link">Clinic visit</Link>
        <Link to="/doctors" className="home-services__link">Video consultation</Link>
        <Link to="/find-doctor" className="home-services__link">Help me choose a doctor</Link>
        <Link to="/appointments" className="home-services__link">My appointments</Link>
      </nav>
      <p className="text-soft">
        Medical emergency?{" "}
        <a href="tel:112" className="home-services__call-link">Call 112</a>
      </p>
    </div>
  </section>
);

export default ServicesSection;
