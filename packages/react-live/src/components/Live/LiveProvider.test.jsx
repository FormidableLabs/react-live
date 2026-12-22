import { useContext, useEffect } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import LiveContext from "./LiveContext";
import LiveProvider from "./LiveProvider";
import LivePreview from "./LivePreview";
import LiveError from "./LiveError";

/**
 * These scenarios are ported from the Storybook stories that used to live
 * alongside these components. Storybook was never wired into CI, so they were
 * only ever checked by eye; here they are assertions.
 */

const renderLive = (props) =>
  render(
    <LiveProvider {...props}>
      <LivePreview />
      <LiveError data-testid="live-error" />
    </LiveProvider>,
  );

describe("rendering code", () => {
  it.each([false, true])(
    "renders a delayed noInline result (ssr: %s)",
    async (ssr) => {
      renderLive({
        noInline: true,
        ssr,
        code: "Promise.resolve().then(() => render(<strong>delayed</strong>))",
      });
      expect(await screen.findByText("delayed")).toBeDefined();
    },
  );

  it("ignores delayed noInline callbacks from an older edit", async () => {
    const scope = {
      capture: vi.fn(),
    };
    const { rerender } = renderLive({
      noInline: true,
      scope,
      code: "capture(() => render(<strong>old</strong>))",
    });
    await waitFor(() => expect(scope.capture).toHaveBeenCalledOnce());
    const [complete] = scope.capture.mock.calls[0];
    rerender(
      <LiveProvider noInline scope={scope} code="render(<strong>new</strong>)">
        <LivePreview />
      </LiveProvider>,
    );
    await screen.findByText("new");
    act(complete);
    expect(document.querySelector("strong").textContent).toBe("new");
  });

  it("renders inline JSX", async () => {
    renderLive({ code: "<strong>Hello World!</strong>" });
    expect(await screen.findByText("Hello World!")).toBeDefined();
  });

  it("renders a function component", async () => {
    renderLive({ code: "() => <h3>So functional. Much wow!</h3>" });
    expect(
      await screen.findByRole("heading", { name: "So functional. Much wow!" }),
    ).toBeDefined();
  });

  it("renders a class component", async () => {
    renderLive({
      code: `class Greeting extends React.Component {
        render() { return <h3>Class component</h3> }
      }`,
    });
    expect(
      await screen.findByRole("heading", { name: "Class component" }),
    ).toBeDefined();
  });

  it("renders hooks state and responds to interaction", async () => {
    const user = userEvent.setup();
    renderLive({
      code: `function LikeButton() {
        const [likes, increaseLikes] = React.useState(0)
        return (
          <div>
            <p>{likes} likes</p>
            <button onClick={() => increaseLikes(likes + 1)}>like</button>
          </div>
        )
      }`,
    });

    expect(await screen.findByText("0 likes")).toBeDefined();
    await user.click(screen.getByRole("button", { name: "like" }));
    expect(await screen.findByText("1 likes")).toBeDefined();
  });

  it("requires `render` to be called when noInline is set", async () => {
    renderLive({
      noInline: true,
      code: `const Hi = () => <h3>No inline</h3>
        render(<Hi />)`,
    });
    expect(
      await screen.findByRole("heading", { name: "No inline" }),
    ).toBeDefined();
  });

  it("reports an error when noInline code never calls render", async () => {
    renderLive({ noInline: true, code: "<h3>nope</h3>" });
    expect(
      await screen.findByText(/No-Inline evaluations must call `render`/),
    ).toBeDefined();
  });

  it("exposes values passed via scope", async () => {
    renderLive({
      code: "<span>{greeting}</span>",
      scope: { greeting: "hello from scope" },
    });
    expect(await screen.findByText("hello from scope")).toBeDefined();
  });

  it("re-transpiles when the code prop changes", async () => {
    const { rerender } = render(
      <LiveProvider code="<h3>first</h3>">
        <LivePreview />
      </LiveProvider>,
    );
    expect(await screen.findByRole("heading", { name: "first" })).toBeDefined();

    rerender(
      <LiveProvider code="<h3>second</h3>">
        <LivePreview />
      </LiveProvider>,
    );
    expect(
      await screen.findByRole("heading", { name: "second" }),
    ).toBeDefined();
  });
});

describe("edited code", () => {
  const setup = (props) => {
    let changeCode;
    const CaptureOnChange = () => {
      const { onChange } = useContext(LiveContext);
      useEffect(() => {
        changeCode = onChange;
      }, [onChange]);
      return null;
    };
    const ui = (nextProps) => (
      <LiveProvider {...nextProps}>
        <CaptureOnChange />
        <LivePreview />
      </LiveProvider>
    );
    const { rerender } = render(ui(props));
    return {
      edit: (code) => act(async () => changeCode(code)),
      update: (nextProps) => act(async () => rerender(ui(nextProps))),
    };
  };

  it("survives a re-render with a new scope object", async () => {
    const code = "<h3>original {name}</h3>";
    const { edit, update } = setup({ code, scope: { name: "one" } });
    await edit("<h3>edited {name}</h3>");
    expect(screen.getByRole("heading").textContent).toBe("edited one");

    await update({ code, scope: { name: "two" } });
    expect(screen.getByRole("heading").textContent).toBe("edited two");
  });

  it("is replaced when the code prop changes, also when it changes back", async () => {
    const { edit, update } = setup({ code: "<h3>first</h3>", scope: {} });
    await edit("<h3>edited</h3>");

    await update({ code: "<h3>second</h3>", scope: {} });
    expect(screen.getByRole("heading").textContent).toBe("second");

    await update({ code: "<h3>first</h3>", scope: {} });
    expect(screen.getByRole("heading").textContent).toBe("first");
  });
});

describe("TypeScript", () => {
  const tsCode = `const greet = (name: string): string => \`Hi \${name}\`
    render(<h3>{greet("TS")}</h3>)`;

  it("strips TypeScript syntax by default", async () => {
    renderLive({ code: tsCode, noInline: true });
    expect(await screen.findByRole("heading", { name: "Hi TS" })).toBeDefined();
  });

  it("errors on TypeScript syntax when enableTypeScript is false", async () => {
    renderLive({ code: tsCode, noInline: true, enableTypeScript: false });
    expect(await screen.findByTestId("live-error")).toBeDefined();
  });
});

describe("errors", () => {
  it("surfaces a syntax error", async () => {
    renderLive({ code: "<div>" });
    expect(await screen.findByTestId("live-error")).toBeDefined();
  });

  it("recovers once the code becomes valid again", async () => {
    const { rerender } = render(
      <LiveProvider code="<div>">
        <LivePreview />
        <LiveError data-testid="live-error" />
      </LiveProvider>,
    );
    expect(await screen.findByTestId("live-error")).toBeDefined();

    rerender(
      <LiveProvider code="<h3>fixed</h3>">
        <LivePreview />
        <LiveError data-testid="live-error" />
      </LiveProvider>,
    );
    expect(await screen.findByRole("heading", { name: "fixed" })).toBeDefined();
  });

  it("renders nothing when there is no error", async () => {
    render(
      <LiveProvider code="<h3>fine</h3>">
        <LivePreview />
        <LiveError data-testid="live-error" />
      </LiveProvider>,
    );
    // Wait for the successful render before asserting the absence of an error,
    // otherwise this passes simply because nothing has happened yet.
    await screen.findByRole("heading", { name: "fine" });
    expect(screen.queryByTestId("live-error")).toBeNull();
  });
});

/**
 * The previous versions of these four tests asserted nothing: they chained off
 * React's `act()` thenable, which is not a real Promise, so the runner never
 * awaited them and the callbacks ran after the test had already passed.
 */
describe("transformCode", () => {
  it("applies a synchronous transformCode function", async () => {
    const transformCode = vi.fn((code) => `render(<div>${code}</div>)`);

    renderLive({
      code: "hello",
      noInline: true,
      transformCode,
    });
    expect(await screen.findByText("hello")).toBeDefined();
    expect(transformCode).toHaveBeenCalledOnce();
  });

  it("applies an asynchronous transformCode function", async () => {
    renderLive({
      code: "hello",
      noInline: true,
      transformCode: (code) => Promise.resolve(`render(<div>${code}</div>)`),
    });
    expect(await screen.findByText("hello")).toBeDefined();
  });

  it("ignores stale asynchronous transform results", async () => {
    const resolvers = new Map();
    const transformCode = (code) => {
      const { promise, resolve } = Promise.withResolvers();
      resolvers.set(code, resolve);
      return promise;
    };
    const { rerender } = render(
      <LiveProvider code="first" transformCode={transformCode}>
        <LivePreview />
      </LiveProvider>,
    );

    rerender(
      <LiveProvider code="second" transformCode={transformCode}>
        <LivePreview />
      </LiveProvider>,
    );

    await act(async () => {
      resolvers.get("second")("<strong>second</strong>");
    });
    expect(screen.getByText("second")).toBeDefined();

    await act(async () => {
      resolvers.get("first")("<strong>first</strong>");
    });
    expect(screen.queryByText("first")).toBeNull();
    expect(screen.getByText("second")).toBeDefined();
  });

  it("catches errors from a synchronous transformCode function", async () => {
    renderLive({
      code: "hello",
      noInline: true,
      transformCode: () => {
        throw new Error("testError");
      },
    });
    expect(await screen.findByText(/testError/)).toBeDefined();
  });

  it("catches errors from an asynchronous transformCode function", async () => {
    renderLive({
      code: "hello",
      noInline: true,
      transformCode: () => Promise.reject(new Error("testError")),
    });
    expect(await screen.findByText(/testError/)).toBeDefined();
  });
});
