import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test } from "bun:test";
import type { LibraryItem } from "../../api/types";
import { mockTauri } from "../../test/setup";
import QuickPastePage from "./QuickPastePage";
import { resetClipboardStore } from "../../stores/clipboardStore";

const item: LibraryItem = {
  id: "item-1",
  kind: "clipboard",
  title: null,
  description: null,
  content: "copied text",
  notes: null,
  content_type: "plain_text",
  language: null,
  project_id: null,
  category_id: null,
  pinned: false,
  favorite: false,
  private: false,
  tag_ids: [],
  archived_at: null,
  expires_at: null,
  usage_count: 0,
  last_used_at: null,
  source_app: null,
  created_at: "2026-07-24T12:00:00.000Z",
  updated_at: "2026-07-24T12:00:00.000Z",
};

// The empty state exists so the shortcut is discoverable. Reading only the
// documented default meant that after a rebind it advertised a combination the
// app no longer listens for - the one failure it was written to prevent.
test("the empty state names the rebound shortcut, not the documented default", async () => {
  mockTauri((command) => {
    if (command === "search_items") return { items: [], total: 0, limit: 50, offset: 0 };
    if (command === "get_settings") {
      return { custom_shortcuts: { open_quick_paste: "CmdOrCtrl+Alt+V" } };
    }
    if (command === "direct_paste_supported") return false;
    return undefined;
  });
  render(<QuickPastePage />);

  expect(await screen.findByText("Nothing captured yet")).toBeDefined();

  // KeyCombo reads the whole binding out as one string, which is the exact
  // thing being asserted: the rebound accelerator, not the documented default.
  expect(await screen.findByText("Ctrl + Alt + V")).toBeDefined();
  expect(screen.queryByText("Ctrl + Shift + V")).toBeNull();
});

test("copies and closes with manual-paste guidance when direct paste is unsupported", async () => {
  const calls: string[] = [];
  mockTauri((command) => {
    calls.push(command);
    if (command === "direct_paste_supported") return false;
    if (command === "search_items") {
      return { items: [item], total: 1, limit: 50, offset: 0 };
    }
    if (command === "copy_item") {
      return { item_id: item.id, copied_at: item.updated_at, auto_clear_at: null };
    }
    if (command === "plugin:window|close") return undefined;
    throw new Error(`Unexpected command: ${command}`);
  });
  render(<QuickPastePage />);

  // The Enter key is drawn as a key cap now, so the guidance beside it is
  // what carries the words.
  expect(await screen.findByText("copies, then paste manually")).toBeDefined();
  fireEvent.click(await screen.findByRole("option", { name: /copied text/i }));

  await waitFor(() => expect(calls).toContain("plugin:window|close"));
  expect(calls.indexOf("copy_item")).toBeLessThan(calls.indexOf("plugin:window|close"));
  expect(calls).not.toContain("direct_paste");
});

test("keeps a private capture out of the Quick Paste row and preview", async () => {
  const secret = { ...item, private: true, content: "sk_test_ExampleOnly1234567890" };
  mockTauri((command) => {
    if (command === "direct_paste_supported") return true;
    if (command === "search_items") return { items: [secret], total: 1, limit: 50, offset: 0 };
    return undefined;
  });
  const { container } = render(<QuickPastePage />);

  await screen.findByRole("option");
  expect(container.textContent).not.toContain(secret.content);
  expect(screen.getByRole("option", { name: /private capture/i })).toBeDefined();
});

test("closes on Escape even when the search input has native handling", async () => {
  const calls: string[] = [];
  mockTauri((command) => {
    calls.push(command);
    if (command === "direct_paste_supported") return false;
    if (command === "search_items") {
      return { items: [item], total: 1, limit: 50, offset: 0 };
    }
    if (command === "plugin:window|close") return undefined;
    throw new Error(`Unexpected command: ${command}`);
  });
  render(<QuickPastePage />);

  const input = await screen.findByPlaceholderText("Search clipboard history");
  fireEvent.keyDown(input, { key: "Escape" });

  await waitFor(() => expect(calls).toContain("plugin:window|close"));
});

test("pastes the numbered row on Ctrl and a digit", async () => {
  const actions: string[] = [];
  const second = { ...item, id: "item-2", content: "second capture" };
  mockTauri((command, args) => {
    if (command === "direct_paste_supported") return true;
    if (command === "search_items") {
      return { items: [item, second], total: 2, limit: 50, offset: 0 };
    }
    if (command === "direct_paste") {
      actions.push((args as { id: string }).id);
      return { item_id: second.id, copied_at: second.updated_at, auto_clear_at: null };
    }
    if (command === "plugin:window|close") {
      actions.push("closed");
      return undefined;
    }
    throw new Error(`Unexpected command: ${command}`);
  });
  render(<QuickPastePage />);

  const search = await screen.findByRole("searchbox");
  fireEvent.keyDown(search, { key: "2", ctrlKey: true });

  // The second row, not whatever the arrow keys had selected.
  await waitFor(() => expect(actions).toEqual(["item-2", "closed"]));
});

test("a bare digit types into the search box instead of pasting", async () => {
  const calls: string[] = [];
  mockTauri((command) => {
    calls.push(command);
    if (command === "direct_paste_supported") return true;
    if (command === "search_items") {
      return { items: [item], total: 1, limit: 50, offset: 0 };
    }
    throw new Error(`Unexpected command: ${command}`);
  });
  render(<QuickPastePage />);

  const search = await screen.findByRole("searchbox");
  fireEvent.keyDown(search, { key: "1" });

  expect(calls).not.toContain("direct_paste");
});

test("numbers the first nine rows so the shortcut is readable", async () => {
  mockTauri((command) => {
    if (command === "direct_paste_supported") return true;
    if (command === "search_items") {
      return {
        items: [item, { ...item, id: "item-2", content: "second capture" }],
        total: 2,
        limit: 50,
        offset: 0,
      };
    }
    throw new Error(`Unexpected command: ${command}`);
  });
  render(<QuickPastePage />);

  const options = await screen.findAllByRole("option");
  expect(options[0].textContent).toContain("1");
  expect(options[1].textContent).toContain("2");
});

test("F8 cycles the transform and the preview reflects the active one", async () => {
  mockTauri((command) => {
    if (command === "direct_paste_supported") return true;
    if (command === "search_items") {
      return { items: [item], total: 1, limit: 50, offset: 0 };
    }
    throw new Error(`Unexpected command: ${command}`);
  });
  render(<QuickPastePage />);

  const search = await screen.findByRole("searchbox");
  // The first transform is `trim`; the second is `lowercase`.
  fireEvent.keyDown(search, { key: "F8" });
  expect((await screen.findByTestId("transform-preview")).textContent).toBe("copied text");
  fireEvent.keyDown(search, { key: "F8" });
  expect((await screen.findByTestId("transform-preview")).textContent).toBe("copied text");
});

test("Backspace clears the active transform and the preview reverts", async () => {
  mockTauri((command) => {
    if (command === "direct_paste_supported") return true;
    if (command === "search_items") {
      return { items: [{ ...item, content: "  hello  " }], total: 1, limit: 50, offset: 0 };
    }
    throw new Error(`Unexpected command: ${command}`);
  });
  render(<QuickPastePage />);

  const search = await screen.findByRole("searchbox");
  fireEvent.keyDown(search, { key: "T", altKey: true });
  expect((await screen.findByTestId("transform-preview")).textContent).toBe("hello");
  fireEvent.keyDown(search, { key: "Backspace", altKey: true });
  await waitFor(() => {
    expect(screen.queryByTestId("transform-preview")).toBeNull();
  });
});

test("Alt+letter shortcuts pick a transform for the highlighted item", async () => {
  mockTauri((command) => {
    if (command === "direct_paste_supported") return true;
    if (command === "search_items") {
      return { items: [{ ...item, content: "Hello World" }], total: 1, limit: 50, offset: 0 };
    }
    throw new Error(`Unexpected command: ${command}`);
  });
  render(<QuickPastePage />);

  const search = await screen.findByRole("searchbox");
  fireEvent.keyDown(search, { key: "L", altKey: true });
  expect((await screen.findByTestId("transform-preview")).textContent).toBe("hello world");
});

// The badges showed the letter alone and the hint said "a single-letter key",
// but the handler requires Alt: focus is in the search box, where a bare
// letter types into the query. The row now names the modifier it needs.
test("the transform row names the modifier its letters need", async () => {
  mockTauri((command) => {
    if (command === "direct_paste_supported") return true;
    if (command === "search_items") return { items: [item], total: 1, limit: 50, offset: 0 };
    return undefined;
  });
  render(<QuickPastePage />);

  expect((await screen.findByTestId("transform-modifier")).textContent).toBe("Alt+");
  expect(screen.queryByText(/single-letter key/)).toBeNull();

  // And a bare letter really does belong to the query, not to a transform.
  const search = await screen.findByRole("searchbox");
  fireEvent.keyDown(search, { key: "L" });
  expect(screen.queryByTestId("transform-preview")).toBeNull();
});

// Idle, the preview panel took 69px of the window to say "No transform
// selected", and only three of the nine numbered rows fit. It now exists only
// while it has something to preview, and its hint moved to the footer.
test("the transform preview appears only while a transform is active", async () => {
  mockTauri((command) => {
    if (command === "direct_paste_supported") return true;
    if (command === "search_items") return { items: [{ ...item, content: "Hello World" }], total: 1, limit: 50, offset: 0 };
    return undefined;
  });
  render(<QuickPastePage />);

  const search = await screen.findByRole("searchbox");
  // Booleans, not the element: on failure bun would otherwise print a React
  // element's whole fiber tree, which takes minutes.
  const previewShown = () => screen.queryByRole("region", { name: "Transform preview" }) !== null;
  expect(previewShown()).toBe(false);
  expect(screen.queryByText("transform") !== null).toBe(true);

  fireEvent.keyDown(search, { key: "L", altKey: true });
  await waitFor(() => expect(previewShown()).toBe(true));

  fireEvent.keyDown(search, { key: "Backspace", altKey: true });
  await waitFor(() => expect(previewShown()).toBe(false));
});

// Stacked, an image row was two text rows tall and carried no caption.
test("an image row is captioned like any other row", async () => {
  const shot = { ...item, id: "img-1", content_type: "image", content: "images/abc123.png", source_app: "SnippingTool.exe" };
  mockTauri((command) => {
    if (command === "direct_paste_supported") return true;
    if (command === "search_items") return { items: [shot], total: 1, limit: 50, offset: 0 };
    return undefined;
  });
  render(<QuickPastePage />);

  const row = await screen.findByRole("option");
  expect(row.textContent).toContain("SnippingTool.exe");
});

test("moving the selection clears the active transform", async () => {
  const second = { ...item, id: "item-2", content: "second" };
  mockTauri((command) => {
    if (command === "direct_paste_supported") return true;
    if (command === "search_items") {
      return { items: [item, second], total: 2, limit: 50, offset: 0 };
    }
    throw new Error(`Unexpected command: ${command}`);
  });
  render(<QuickPastePage />);

  const search = await screen.findByRole("searchbox");
  fireEvent.keyDown(search, { key: "T", altKey: true });
  expect((await screen.findByTestId("transform-preview")).textContent).toBe("copied text");
  fireEvent.keyDown(search, { key: "ArrowDown" });
  await waitFor(() => {
    expect(screen.queryByTestId("transform-preview")).toBeNull();
  });
});

test("image items disable the transform row and show the empty state", async () => {
  const imageItem: LibraryItem = { ...item, id: "img-1", content_type: "image", content: "img.png" };
  mockTauri((command) => {
    if (command === "direct_paste_supported") return true;
    if (command === "search_items") {
      return { items: [imageItem], total: 1, limit: 50, offset: 0 };
    }
    throw new Error(`Unexpected command: ${command}`);
  });
  render(<QuickPastePage />);

  await screen.findByText("Image items have no transforms");
  // The "Trim" chip is one of the first chips; disabled buttons are still in
  // the DOM but reject clicks and ignore keys.
  const search = await screen.findByRole("searchbox");
  fireEvent.keyDown(search, { key: "T", altKey: true });
  expect(screen.queryByTestId("transform-preview")).toBeNull();
});

test("an invalid transform surfaces the error and Enter does not paste", async () => {
  const pasted: string[] = [];
  mockTauri((command, args) => {
    if (command === "direct_paste_supported") return true;
    if (command === "search_items") {
      return { items: [{ ...item, content: "!!!" }], total: 1, limit: 50, offset: 0 };
    }
    if (command === "direct_paste") {
      pasted.push((args as { id: string }).id);
      return { item_id: item.id, copied_at: item.updated_at, auto_clear_at: null };
    }
    throw new Error(`Unexpected command: ${command}`);
  });
  render(<QuickPastePage />);

  const search = await screen.findByRole("searchbox");
  // Base64 decode of "!!!" is not valid base64, so the preview pane surfaces
  // an error and the paste call never leaves Quick Paste.
  fireEvent.keyDown(search, { key: "D", altKey: true });
  expect(await screen.findByRole("alert")).toBeDefined();
  expect(pasted).toEqual([]);
});

test("pasting forwards the active transform to direct_paste", async () => {
  const pasted: { id: string; transform: unknown }[] = [];
  mockTauri((command, args) => {
    if (command === "direct_paste_supported") return true;
    if (command === "search_items") {
      return { items: [item], total: 1, limit: 50, offset: 0 };
    }
    if (command === "direct_paste") {
      pasted.push(args as { id: string; transform: unknown });
      return { item_id: item.id, copied_at: item.updated_at, auto_clear_at: null };
    }
    if (command === "plugin:window|close") return undefined;
    throw new Error(`Unexpected command: ${command}`);
  });
  render(<QuickPastePage />);

  const search = await screen.findByRole("searchbox");
  fireEvent.keyDown(search, { key: "U", altKey: true });
  fireEvent.keyDown(search, { key: "Enter" });

  await waitFor(() => expect(pasted).toHaveLength(1));
  expect(pasted[0].transform).toBe("uppercase");
});

test("regex mode sends the pattern as `regex` and skips the FTS5 text field", async () => {
  const queries: unknown[] = [];
  mockTauri((command, args) => {
    if (command === "direct_paste_supported") return true;
    if (command === "search_items") {
      queries.push((args as { query: unknown }).query);
      return { items: [item], total: 1, limit: 50, offset: 0 };
    }
    throw new Error(`Unexpected command: ${command}`);
  });
  render(<QuickPastePage />);

  const search = await screen.findByRole("searchbox");
  // Switch to Regex mode via the segmented toggle.
  fireEvent.click(await screen.findByRole("button", { name: "Regex" }));
  fireEvent.change(search, { target: { value: "v\\d+" } });

  await waitFor(() => expect(queries.length).toBeGreaterThan(0));
  const last = queries[queries.length - 1] as { regex?: unknown; text?: unknown };
  expect(last.regex).toBe("v\\d+");
  expect(last.text).toBeNull();
});

test("an invalid regex surfaces an inline error and keeps prior rows on screen", async () => {
  const queries: unknown[] = [];
  let mode: "ok" | "bad" = "ok";
  mockTauri((command, args) => {
    if (command === "direct_paste_supported") return true;
    if (command === "search_items") {
      queries.push((args as { query: unknown }).query);
      if (mode === "bad") {
        throw { code: "invalid_regex", message: "regex parse error:\n    [unclosed" };
      }
      return { items: [item], total: 1, limit: 50, offset: 0 };
    }
    throw new Error(`Unexpected command: ${command}`);
  });
  render(<QuickPastePage />);

  const search = await screen.findByRole("searchbox");
  // Land a good result first.
  fireEvent.change(search, { target: { value: "first" } });
  await waitFor(() => expect(screen.findByRole("option")).resolves.toBeDefined());
  // Now switch to regex and request a broken pattern.
  fireEvent.click(screen.getByRole("button", { name: "Regex" }));
  mode = "bad";
  fireEvent.change(search, { target: { value: "[unclosed" } });
  // The page renders the typed error inline above the (still-visible) rows.
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("Invalid regex");
  expect(alert.textContent).toContain("[unclosed");
  // The prior list is still on screen.
  expect(screen.getByRole("option")).toBeDefined();
  // Dismiss clears the error and returns to Literal mode.
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  expect(screen.getByRole("button", { name: "Literal" }).getAttribute("aria-pressed")).toBe("true");
  // The query text reverts to the last successful value.
  expect((search as HTMLInputElement).value).toBe("first");
});

test("regex mode persists across navigating away and back within a session", async () => {
  const { unmount } = render(<QuickPastePage />);
  fireEvent.click(await screen.findByRole("button", { name: "Regex" }));
  unmount();

  // A second mount reads the same store, so the mode the user set survives.
  render(<QuickPastePage />);
  expect((await screen.findByRole("button", { name: "Regex" })).getAttribute("aria-pressed")).toBe("true");
});

afterEach(() => {
  resetClipboardStore();
});

test("teaches the shortcuts when nothing has been captured yet", async () => {
  mockTauri((command) => {
    if (command === "direct_paste_supported") return true;
    if (command === "search_items") return { items: [], total: 0, limit: 50, offset: 0 };
    throw new Error(`Unexpected command: ${command}`);
  });
  render(<QuickPastePage />);

  expect(await screen.findByText("Nothing captured yet")).toBeDefined();
  // The bindings come from the documented schema, so the empty state cannot
  // advertise a combination the app does not listen for.
  expect(screen.getByText("Ctrl + Shift + V")).toBeDefined();
  expect(screen.getByText("Ctrl + Shift + F")).toBeDefined();
});

// A row shows one line, and it used to be the first one whatever was typed:
// searching "order" listed a changelog as "## 2.4.0", with no sign of why.
test("a row matched below its first line shows the line that matched", async () => {
  const changelog = { ...item, title: null, content_type: "markdown", content: "## 2.4.0\n- Faster order search" };
  mockTauri((command) => {
    if (command === "direct_paste_supported") return true;
    if (command === "search_items") return { items: [changelog], total: 1, limit: 50, offset: 0 };
    throw new Error(`Unexpected command: ${command}`);
  });
  render(<QuickPastePage />);

  fireEvent.change(await screen.findByRole("searchbox"), { target: { value: "order" } });

  await waitFor(() => {
    const mark = document.querySelector("mark");
    expect(mark?.textContent).toBe("order");
    expect(mark?.parentElement?.textContent).toBe("… - Faster order search");
  });
});

test("marks the typed term inside a matching row", async () => {
  mockTauri((command) => {
    if (command === "direct_paste_supported") return true;
    if (command === "search_items") {
      return { items: [{ ...item, title: "release notes" }], total: 1, limit: 50, offset: 0 };
    }
    throw new Error(`Unexpected command: ${command}`);
  });
  render(<QuickPastePage />);

  const search = await screen.findByRole("searchbox");
  fireEvent.change(search, { target: { value: "notes" } });

  await waitFor(() => {
    const marks = Array.from(document.querySelectorAll("mark")).map((node) => node.textContent);
    expect(marks).toContain("notes");
  });
});

// A row shows one line. The pane beside the list shows all of the selected
// capture, so what Enter will paste is seen before it is pressed.
test("shows the whole selected capture beside the list", async () => {
  const multi = { ...item, id: "multi", content: "first line\nsecond line\nthird line" };
  mockTauri((command) => {
    if (command === "direct_paste_supported") return true;
    if (command === "search_items") return { items: [multi], total: 1, limit: 50, offset: 0 };
    if (command === "get_settings") return { paste_format: "plain_text" };
    return undefined;
  });
  render(<QuickPastePage />);

  const pane = await screen.findByRole("region", { name: "Selected capture" });
  expect(pane.querySelector("pre")?.textContent).toBe("first line\nsecond line\nthird line");
  await waitFor(() => expect(pane.textContent).toContain("Plain text"));
});
