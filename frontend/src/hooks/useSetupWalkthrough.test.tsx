import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { useSetupWalkthrough } from "./useSetupWalkthrough";

describe("useSetupWalkthrough", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("starts intro for a signed-in user with no projects", () => {
    const { result } = renderHook(() =>
      useSetupWalkthrough({
        userId: "u1",
        authLoading: false,
        projectCount: 0,
        hasOpenProject: false,
        listReady: true,
      }),
    );
    expect(result.current.phase).toBe("intro");
  });

  it("skips when setup was already completed", () => {
    localStorage.setItem("vibeprompt_setup_v1:u1", "done");
    const { result } = renderHook(() =>
      useSetupWalkthrough({
        userId: "u1",
        authLoading: false,
        projectCount: 0,
        hasOpenProject: false,
        listReady: true,
      }),
    );
    expect(result.current.phase).toBe("done");
  });

  it("skips for accounts that already have projects", () => {
    const { result } = renderHook(() =>
      useSetupWalkthrough({
        userId: "u1",
        authLoading: false,
        projectCount: 2,
        hasOpenProject: false,
        listReady: true,
      }),
    );
    expect(result.current.phase).toBe("done");
    expect(localStorage.getItem("vibeprompt_setup_v1:u1")).toBe("done");
  });

  it("advances intro → brief → workbench and persists on dismiss", () => {
    const { result, rerender } = renderHook(
      (props) => useSetupWalkthrough(props),
      {
        initialProps: {
          userId: "u1",
          authLoading: false,
          projectCount: 0,
          hasOpenProject: false,
          listReady: true,
        },
      },
    );

    expect(result.current.phase).toBe("intro");

    act(() => {
      result.current.startBrief();
    });
    expect(result.current.phase).toBe("brief");

    rerender({
      userId: "u1",
      authLoading: false,
      projectCount: 1,
      hasOpenProject: true,
      listReady: true,
    });
    expect(result.current.phase).toBe("workbench");

    act(() => {
      result.current.dismissWorkbench();
    });
    expect(result.current.phase).toBe("done");
    expect(localStorage.getItem("vibeprompt_setup_v1:u1")).toBe("done");
  });
});
