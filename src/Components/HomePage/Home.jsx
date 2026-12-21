import React from "react";
import Banner from "./Banner";
import PopularDepartments from "./PopularDepartments";
import Offer from "./Offer";
import Contact from "./Contact";
import Reveal from "../Common/Reveal";
import treatmentRoom from "../../assets/treatment-room.webp";
import "./Home.css";

const Home = () => (
  <main>
    <Banner />
    <div className="home__divider">
      <div className="home__departments-grid">
        <Reveal className="home__departments">
          <div className="home__photo-frame photo-zoom">
            <img src={treatmentRoom} alt="A bright dental treatment room" loading="lazy" className="home__photo" />
          </div>
        </Reveal>
        <Reveal>
          <PopularDepartments isHomePage />
        </Reveal>
        <Reveal>
          <Offer />
        </Reveal>
      </div>
    </div>
    <Contact />
  </main>
);

export default Home;
