import React from "react";
import { Link } from "react-router-dom";
import "./Offer.css";

// Practical information, the way a clinic would put it on its own site.
const Offer = () => (
  <section aria-labelledby="visiting">
    <h2 id="visiting" className="section-title">Visiting the clinic</h2>

    <dl className="home-offer__details">
      <div>
        <dt className="strong-text">Where</dt>
        <dd className="home-offer__detail-value">
          Health Connect Clinic, MG Road, Pune. Reception is on the ground floor; parking is behind the building.
        </dd>
      </div>
      <div>
        <dt className="strong-text">Hours</dt>
        <dd className="home-offer__detail-value">
          Each doctor keeps their own hours, shown on their page. Reception is open Monday to Saturday, 9 am to 7 pm.
        </dd>
      </div>
      <div>
        <dt className="strong-text">Paying</dt>
        <dd className="home-offer__detail-value">
          The fee is on each doctor's page. Pay online when you book, or by cash, card or UPI at the desk.
        </dd>
      </div>
      <div>
        <dt className="strong-text">Cancelling</dt>
        <dd className="home-offer__detail-value">
          Cancel or move your visit from{" "}
          <Link to="/appointments" className="home-offer__detail-link">
            My appointments
          </Link>
          . Online payments are refunded in full if you cancel at least 4 hours before.
        </dd>
      </div>
      <div>
        <dt className="strong-text">Video visits</dt>
        <dd className="home-offer__detail-value">
          The call link appears in your appointment 10 minutes before the start. A phone with a camera is enough.
        </dd>
      </div>
      <div>
        <dt className="strong-text">Bring</dt>
        <dd className="home-offer__detail-value">
          Any old prescriptions or reports. You can also upload them to{" "}
          <Link to="/records" className="home-offer__detail-link">
            your records
          </Link>{" "}
          beforehand so the doctor can see them.
        </dd>
      </div>
    </dl>
  </section>
);

export default Offer;
