import React, { useState } from "react";
import { toast, ToastContainer } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";
import contactImage from "../../assets/contact.jpg";
import Reveal from "../Common/Reveal";
import { API_URL } from "../../config";
import { nameError, emailError, phoneError, firstError } from "../../validation";
import "./Contact.css";

const Contact = () => {
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    phone: "",
    subject: "",
    message: "",
  });

  const [loading, setLoading] = useState(false);

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const problem = firstError(
      nameError(formData.name),
      emailError(formData.email),
      phoneError(formData.phone),
      String(formData.message || "").trim().length < 10 ? "Message should be at least 10 characters." : ""
    );
    if (problem) return toast.error(problem);
    setLoading(true);

    try {
      const res = await fetch(`${API_URL}/contact`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(formData),
      });
      const result = await res.json();

      if (!res.ok) {
        toast.error(result.detail || "Something went wrong. Try again.");
        return;
      }
      toast.success(result.message || "Message sent", { position: "top-right" });
      setFormData({
        name: "",
        email: "",
        phone: "",
        subject: "",
        message: "",
      });
    } catch {
      toast.error("Server not responding. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="home-contact__section" id="contact">
      <ToastContainer />
      <Reveal className="home-contact__container">
        <h2 className="home-contact__heading">
          Write to us
        </h2>
        <p className="home-contact__intro">
          Questions about a booking, a bill or a report? Reception reads every message and usually replies the same day.
          For anything urgent, call +91 98765 43210.
        </p>

        <div className="home-contact__columns">
          <div className="home-contact__photo-column">
            <img src={contactImage} alt="Contact us" className="home-contact__photo" />
          </div>

          <form
            onSubmit={handleSubmit}
            className="home-contact__form"
          >
            <input
              required
              name="name"
              type="text"
              value={formData.name}
              onChange={handleChange}
              placeholder="Your Name" aria-label="Your Name"
              className="home-contact__field"
            />
            <input
              required
              name="email" autoComplete="email"
              type="email"
              value={formData.email}
              onChange={handleChange}
              placeholder="Your Email" aria-label="Your Email"
              className="home-contact__field"
            />
            <input
              required
              name="phone" autoComplete="tel"
              type="text"
              value={formData.phone}
              onChange={handleChange}
              placeholder="Your Phone Number" aria-label="Your Phone Number"
              className="home-contact__field"
            />
            <input
              required
              name="subject"
              type="text"
              value={formData.subject}
              onChange={handleChange}
              placeholder="Subject" aria-label="Subject"
              className="home-contact__field"
            />
            <textarea
              required
              name="message"
              rows={4}
              value={formData.message}
              onChange={handleChange}
              placeholder="Message" aria-label="Message"
              className="home-contact__field"
            />

            <button
              type="submit"
              disabled={loading}
              className="button-primary-submit"
            >
              {loading ? "Sending..." : "Send message"}
            </button>
          </form>
        </div>
      </Reveal>
    </section>
  );
};

export default Contact;
