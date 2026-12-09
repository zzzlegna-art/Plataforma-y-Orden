import { createContext, useContext, useEffect } from "react";

type StartupOutcome = "mounted" | "blocked";
export const StartupContext = createContext<{ pending: boolean; settle: (outcome: StartupOutcome) => void } | null>(null);

/** Este efecto se ejecuta solo cuando el árbol de la ruta realmente se montó. */
export function StartupSettled({ outcome = "mounted" }: { outcome?: StartupOutcome }) {
  const startup = useContext(StartupContext);
  useEffect(() => {
    if (startup?.pending) startup.settle(outcome);
  }, [startup, outcome]);
  return null;
}
