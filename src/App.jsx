// Keep this first: it sets the order in which the style layers apply.
import "./index.css";
import React from "react";
import { Routes, Route } from "react-router-dom";
import Navbar from "./Components/Common/Navbar";
import Footer from "./Components/Common/Footer";
import Home from "./Components/HomePage/Home";
import Doctors from "./Components/Pages/Doctors";
import About from "./Components/Pages/About";
import Contact from "./Components/Pages/Contact";
import Signin from "./Components/Pages/Signin";
import Signup from "./Components/Pages/Signup";
import Departments from "./Components/Pages/Departments";
import News from "./Components/Pages/News";
import DoctorDetails from "./Components/Pages/DoctorDetails";
import Appointments from "./Components/Pages/Appointments";
import Profile from "./Components/Pages/Profile";
import ForgotPassword from "./Components/Pages/ForgotPassword";
import Admin from "./Components/Pages/Admin";
import Records from "./Components/Pages/Records";
import DoctorPortal from "./Components/Pages/DoctorPortal";
import Prescription from "./Components/Pages/Prescription";
import JoinAsDoctor from "./Components/Pages/JoinAsDoctor";
import Notifications from "./Components/Pages/Notifications";
import FindDoctor from "./Components/Pages/FindDoctor";
import NotFound from "./Components/Pages/NotFound";

const MainLayout = ({ children }) => (
  <>
    <Navbar />
    {children}
    <Footer />
  </>
);

const AuthLayout = ({ children }) => <>{children}</>;

function App() {
  return (
    <Routes>
      <Route
        path="/"
        element={
          <MainLayout>
            <Home />
          </MainLayout>
        }
      />
      <Route
        path="/doctors"
        element={
          <MainLayout>
            <Doctors />
          </MainLayout>
        }
      />
      <Route
        path="/doctor/:department"
        element={
          <MainLayout>
            <Doctors />
          </MainLayout>
        }
      />
      <Route
        path="/appointment/:id"
        element={
          <MainLayout>
            <DoctorDetails />
          </MainLayout>
        }
      />
      <Route
        path="/about"
        element={
          <MainLayout>
            <About />
          </MainLayout>
        }
      />
      <Route
        path="/contact"
        element={
          <MainLayout>
            <Contact />
          </MainLayout>
        }
      />
      <Route
        path="/news"
        element={
          <MainLayout>
            <News />
          </MainLayout>
        }
      />

      <Route
        path="/prescription/:id"
        element={
          <MainLayout>
            <Prescription />
          </MainLayout>
        }
      />
      <Route
        path="/find-doctor"
        element={
          <MainLayout>
            <FindDoctor />
          </MainLayout>
        }
      />
      <Route
        path="/notifications"
        element={
          <MainLayout>
            <Notifications />
          </MainLayout>
        }
      />
      <Route
        path="/join-as-doctor"
        element={
          <MainLayout>
            <JoinAsDoctor />
          </MainLayout>
        }
      />
      <Route
        path="/doctor-portal"
        element={
          <MainLayout>
            <DoctorPortal />
          </MainLayout>
        }
      />
      <Route
        path="/records"
        element={
          <MainLayout>
            <Records />
          </MainLayout>
        }
      />
      <Route
        path="/admin"
        element={
          <MainLayout>
            <Admin />
          </MainLayout>
        }
      />
      <Route
        path="/profile"
        element={
          <MainLayout>
            <Profile />
          </MainLayout>
        }
      />
      <Route
        path="/appointments"
        element={
          <MainLayout>
            <Appointments />
          </MainLayout>
        }
      />
      <Route
        path="/signin"
        element={
          <AuthLayout>
            <Signin />
          </AuthLayout>
        }
      />
      <Route
        path="/forgot-password"
        element={
          <AuthLayout>
            <ForgotPassword />
          </AuthLayout>
        }
      />
      <Route
        path="/signup"
        element={
          <AuthLayout>
            <Signup />
          </AuthLayout>
        }
      />
      <Route
        path="/department"
        element={
          <MainLayout>
            <Departments />
          </MainLayout>
        }
      />
      <Route
        path="/news"
        element={
          <MainLayout>
            <News />
          </MainLayout>
        }
      />
      {/* Any other address */}
      <Route
        path="*"
        element={
          <MainLayout>
            <NotFound />
          </MainLayout>
        }
      />
    </Routes>
  );
}

export default App;
