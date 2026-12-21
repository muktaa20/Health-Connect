import React, { useState } from "react";
import { BadgeCheck } from "lucide-react";
import "./About.css";

const checklistItems = [
  "State-of-the-art medical facilities and equipment.",
  "Experienced doctors and friendly, supportive staff.",
  "Comprehensive care to each patient’s needs.",
];

const extraChecklistItems = [
  "24/7 emergency support with modern infrastructure.",
  "Affordable treatment plans for all age groups.",
  "Digital health records for seamless follow-ups.",
  "Real-time appointment scheduling and updates.",
  "Trusted by thousands of patients across the country.",
];

const About = () => {
  const [showMore, setShowMore] = useState(false);

  const toggleDetails = () => setShowMore((prev) => !prev);

  return (
    <div className="home-about__layout">

      {/* Left Image Section */}
      <div className="home-about__photos">
        <div className="home-about__photo-stack">
          <img
            src="https://media.istockphoto.com/id/1077729946/photo/young-woman-lies-with-closed-eyes-cosmetologist-making-procedur.jpg?s=612x612&w=0&k=20&c=M-4YOnC0CKOLxUyaTAKMxASozks7UTiNAEdXhmyykb4="
            alt="about1.webp"
            className="home-about__photo-back"
          />
          <img
            src="https://media.istockphoto.com/id/1077729946/photo/young-woman-lies-with-closed-eyes-cosmetologist-making-procedur.jpg?s=612x612&w=0&k=20&c=M-4YOnC0CKOLxUyaTAKMxASozks7UTiNAEdXhmyykb4="
            alt="about2.webp"
            className="home-about__photo-front"
          />
        </div>
      </div>

      {/* Right Text Section */}
      <div className="home-about__content">
        <h4 className="home-about__eyebrow">
          Welcome to the Health Connect
        </h4>
        <h2 className="home-about__title">
          Best Care For Your Good Health
        </h2>
        <p className="home-about__intro">
          At Health Connect, we prioritize compassionate, personalized care that
          meets the unique needs of every patient. Our team of experienced
          professionals is committed to providing the highest quality medical
          services, ensuring you receive the best care possible.
        </p>

        <ul className="home-about__points">
          {checklistItems.map((item, index) => (
            <li
              key={index}
              className="home-about__point"
            >
              <BadgeCheck className="home-about__point-icon" />
              {item}
            </li>
          ))}

          {showMore &&
            extraChecklistItems.map((item, index) => (
              <li
                key={index}
                className="home-about__point"
              >
                <BadgeCheck className="home-about__point-icon" />
                {item}
              </li>
            ))}
        </ul>

        <button
          onClick={toggleDetails}
          className="home-about__details-button"
        >
          {showMore ? "Hide Details" : "Explore Details"}
        </button>
      </div>
    </div>
  );
};

export default About;
