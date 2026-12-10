// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LogoutScreen } from "./logout-screen";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
afterEach(cleanup);

describe("Cierre de sesión Emerald", () => {
  it("muestra el portal y un solo indicador indeterminado mientras está montado", () => {
    const { unmount } = render(<LogoutScreen />);
    const status = screen.getByRole("status");
    expect(status.parentElement).toBe(document.body);
    expect(status.getAttribute("aria-busy")).toBe("true");
    expect(status.classList.contains("nx-logout-emerald")).toBe(true);
    expect(status.querySelectorAll(".nx-logout-ring")).toHaveLength(1);
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.getByText("auth.loggingOut")).toBeTruthy();
    expect(screen.getByText("auth.loggingOutHint")).toBeTruthy();
    expect(screen.getByText("auth.loggingOutSecure")).toBeTruthy();
    unmount();
    expect(screen.queryByRole("status")).toBeNull();
  });
});
