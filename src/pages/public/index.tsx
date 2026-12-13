import { useEffect, useState } from "react";
import "./home-emerald.css";
import DesktopLanding from "./desktop-landing";
import MobileLanding from "./mobile-landing";

const ResponsivePublicLanding = () => {
  const [desktop, setDesktop] = useState(() =>
    typeof window !== "undefined" && window.matchMedia("(min-width: 761px)").matches,
  );
  useEffect(() => {
    const query = window.matchMedia("(min-width: 761px)");
    const sync = () => setDesktop(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);
  return desktop ? <DesktopLanding /> : <MobileLanding />;
};

export default ResponsivePublicLanding;
