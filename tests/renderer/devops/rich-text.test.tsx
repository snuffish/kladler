// @vitest-environment jsdom
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { listOf, ReadPicture, RichText } from "../../../src/renderer/devops/item/RichText.js";

afterEach(cleanup);

const PIC = "https://dev.azure.com/shop/_apis/wit/attachments/1";
const read = (src: string) =>
  src === PIC
    ? Promise.resolve("data:image/png;base64,AA==")
    : Promise.reject(new Error("The picture isn't in Azure DevOps"));

const show = (text: string, format: "html" | "markdown" = "html", picture = read) =>
  render(
    <ReadPicture value={picture}>
      <RichText text={{ format, text }} />
    </ReadPicture>,
  ).container;

describe("a work item's text", () => {
  it("keeps the marks of its HTML, and nothing the author styled", () => {
    const el = show(
      '<div style="color:red" class="x" id="y">One <b>two</b> <i>three</i><br>four</div><ul><li>five</li></ul><table><tr><td colspan="2">six</td></tr></table>',
    );
    expect(el.querySelector("b")?.textContent).toBe("two");
    expect(el.querySelector("li")?.textContent).toBe("five");
    expect(el.querySelector("td")?.getAttribute("colspan")).toBe("2");
    expect(el.querySelectorAll("[style], #y, .x")).toHaveLength(0);
  });

  it("runs no script or event handler, and loads nothing from outside", () => {
    const el = show(
      `<script>window.ran = 1</script><img src="x" onerror="window.ran = 1"><p onclick="window.ran = 1">Hi</p>
       <svg onload="window.ran = 1"><a href="https://a.example">in svg</a></svg><iframe src="https://a.example"></iframe>
       <object data="https://a.example"></object><style>p { display: none }</style><form action="https://a.example"><input></form>
       <a href="javascript:window.ran = 1">one</a><a href=" java\nscript:window.ran = 1">two</a><a href="data:text/html,x">three</a>`,
    );
    expect(
      el.querySelectorAll("script, svg, iframe, object, style, form, input, [onclick], [onerror], img"),
    ).toHaveLength(0);
    expect(el.querySelectorAll("a[href^=java], a[href^=data]")).toHaveLength(0);
    expect(el.textContent).toContain("one");
    expect(el.textContent).not.toContain("display: none");
    expect((window as { ran?: number }).ran).toBeUndefined();
  });

  it("opens its links outside the app, and shows a mention as a name", () => {
    const el = show('<a href="https://a.example/x">spec</a> <a href="#" data-vss-mention="version:2.0,1">@Anna L.</a>');
    expect([...el.querySelectorAll("a")].map((a) => [a.textContent, a.href, a.target, a.rel])).toEqual([
      ["spec", "https://a.example/x", "_blank", "noreferrer noopener"],
    ]);
    expect(el.textContent).toBe("spec @Anna L.");
  });

  it.each([
    ["html", (src: string) => `<img src="${src}" alt="Sketch">`],
    ["markdown", (src: string) => `![Sketch](${src})`],
  ] as const)("gets the pictures in %s through main, and links one main refuses", async (format, img) => {
    const el = show(img(PIC), format);
    await waitFor(() => expect(el.querySelector("img")?.getAttribute("src")).toMatch(/^data:/));
    expect(el.querySelector("img")?.alt).toBe("Sketch");
    const outside = show(img("https://a.example/spy.png"), format);
    await waitFor(() => expect(outside.textContent).toContain("isn't in Azure DevOps"));
    expect(outside.querySelector("img")).toBeNull();
    expect(outside.querySelector("a")?.href).toBe("https://a.example/spy.png");
  });

  it("leaves HTML in Markdown as text", () => {
    const el = show('**Hi** <img src="https://a.example/x" onerror="a()">', "markdown");
    expect(el.querySelector("strong")?.textContent).toBe("Hi");
    expect(el.querySelector("img")).toBeNull();
  });
});

describe("acceptance criteria", () => {
  const items = (text: string, format: "html" | "markdown") =>
    listOf({ format, text })?.map((item) => show(item.text, item.format).textContent?.trim()) ?? null;

  it("that are one list are taken apart, whatever wraps it", () => {
    expect(items("<div><ul><li>One <b>email</b></li><li>Never twice</li></ul><br></div>", "html")).toEqual([
      "One email",
      "Never twice",
    ]);
    expect(items("- One **email**\n- Never twice", "markdown")).toEqual(["One email", "Never twice"]);
  });

  it("keep the points under one of them, and what else it holds, with it", () => {
    expect(items("- Card is retried\n  - three times\n  ```\n  - log\n  ```\n- One email", "markdown")).toEqual([
      expect.stringMatching(/^Card is retried\s*three times.*- log/s),
      "One email",
    ]);
  });

  it("with anything else around the list stay whole", () => {
    expect(items(`<ul><li>One</li></ul><img src="${PIC}">`, "html")).toBeNull();
    expect(items("<p>Given a card</p><ul><li>One</li></ul>", "html")).toBeNull();
    expect(items("Given a card\n\n- One", "markdown")).toBeNull();
    expect(items("<div>Given a card</div>", "html")).toBeNull();
  });
});

it("keeps a spaced * literal so 5 * 3 becomes *15* emphasizes only 15", () => {
  const { container } = render(<RichText text={{ format: "markdown", text: "5 * 3 becomes *15*" }} />);
  expect(container.textContent).toBe("5 * 3 becomes 15");
  expect([...container.querySelectorAll("em")].map((el) => el.textContent)).toEqual(["15"]);
});
