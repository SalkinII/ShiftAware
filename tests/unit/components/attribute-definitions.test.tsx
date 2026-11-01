/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AttributeDefinitions } from "@/app/admin/setup/components/AttributeDefinitions";

const ctx = vi.hoisted(() => ({
  roles: [] as string[],
  festivalAdminIds: [] as string[],
}));

vi.mock("@/lib/contexts/EnvironmentContext", () => ({
  useEnvironmentContext: () => ({
    selectedEnvironmentId: "env-bar",
    selectedEnvironment: { id: "env-bar", name: "Bar", festivalId: "fest-1" },
    environments: [],
    loading: false,
  }),
}));
vi.mock("@/lib/auth-client", () => ({
  useAuthSummary: () => ({
    authenticated: true,
    roles: ctx.roles,
    accessibleEnvironmentIds: "all",
    festivalAdminIds: ctx.festivalAdminIds,
    isAdmin: ctx.roles.length > 0,
    loading: false,
  }),
}));
vi.mock("@/components/ui/Toast", () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));
vi.mock("@/components/ui/ConfirmDialog", () => ({ ConfirmDialog: () => null }));

const library = [
  { id: "def-1", name: "first_aid", label: "First aid", type: "BOOLEAN", options: [], usedBy: ["Bar"], answeredCount: 2 },
  { id: "def-2", name: "can_drive", label: "Can drive", type: "BOOLEAN", options: [], usedBy: [], answeredCount: 0 },
];
const requirements = [{ id: "def-1", required: true }];

let createResponse: () => Response;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function sentRequests(method: string, url: string) {
  return vi
    .mocked(fetch)
    .mock.calls.filter(([requested, init]) => requested === url && (init?.method ?? "GET") === method);
}

beforeEach(() => {
  ctx.roles = [];
  ctx.festivalAdminIds = [];
  createResponse = () => json({ data: {} }, 201);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (url === "/api/festivals/fest-1/attribute-definitions") return json({ data: library });
      if (url === "/api/environments/env-bar/attribute-requirements" && method === "GET") {
        return json({ data: requirements });
      }
      if (url === "/api/environments/env-bar/attribute-requirements") return json({ data: {} });
      if (url === "/api/environments/env-bar/attributes" && method === "POST") return createResponse();
      return json({ message: `unexpected ${method} ${url}` }, 404);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("AttributeDefinitions", () => {
  it("shows the festival library with a required-by-this-trade checkbox and a required or optional select", async () => {
    render(<AttributeDefinitions />);

    expect(await screen.findByRole("checkbox", { name: "First aid" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Can drive" })).not.toBeChecked();
    expect(screen.getByRole("combobox", { name: "First aid required" })).toHaveValue("required");
  });

  it("checking a question posts an attribute requirement", async () => {
    render(<AttributeDefinitions />);

    fireEvent.click(await screen.findByRole("checkbox", { name: "Can drive" }));

    await waitFor(() => {
      expect(sentRequests("POST", "/api/environments/env-bar/attribute-requirements")).toHaveLength(1);
    });
    const [, init] = sentRequests("POST", "/api/environments/env-bar/attribute-requirements")[0];
    expect(JSON.parse(init?.body as string)).toEqual({ definitionId: "def-2", required: false });
  });

  it("a trade admin sees no create or edit controls", async () => {
    ctx.roles = ["envAdmin"];
    render(<AttributeDefinitions />);

    await screen.findByRole("checkbox", { name: "First aid" });
    expect(screen.queryByRole("button", { name: "Add Attribute" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit attribute" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete attribute" })).toBeNull();
  });

  it('a festival admin creating "First aid" posts the name as first_aid', async () => {
    ctx.roles = ["festivalAdmin"];
    ctx.festivalAdminIds = ["fest-1"];
    render(<AttributeDefinitions />);

    fireEvent.click(await screen.findByRole("button", { name: "Add Attribute" }));
    fireEvent.change(screen.getByLabelText("Internal Name"), { target: { value: "First aid" } });
    fireEvent.change(screen.getByLabelText("Display Label"), { target: { value: "First aid" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(sentRequests("POST", "/api/environments/env-bar/attributes")).toHaveLength(1);
    });
    const [, init] = sentRequests("POST", "/api/environments/env-bar/attributes")[0];
    expect(JSON.parse(init?.body as string)).toMatchObject({ name: "first_aid", label: "First aid" });
  });

  it("the options input appears only for SELECT and MULTISELECT", async () => {
    ctx.roles = ["festivalAdmin"];
    ctx.festivalAdminIds = ["fest-1"];
    render(<AttributeDefinitions />);

    fireEvent.click(await screen.findByRole("button", { name: "Add Attribute" }));
    expect(screen.queryByLabelText("Options (comma-separated)")).toBeNull();

    fireEvent.change(screen.getByLabelText("Type"), { target: { value: "SELECT" } });
    expect(screen.getByLabelText("Options (comma-separated)")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Type"), { target: { value: "MULTISELECT" } });
    expect(screen.getByLabelText("Options (comma-separated)")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Type"), { target: { value: "TEXT" } });
    expect(screen.queryByLabelText("Options (comma-separated)")).toBeNull();
  });

  it("a 400 shows the field-level message from details", async () => {
    ctx.roles = ["festivalAdmin"];
    ctx.festivalAdminIds = ["fest-1"];
    createResponse = () =>
      json(
        {
          error: "Validation error",
          message: "Request validation failed",
          details: [
            {
              path: "name",
              message: "Must start with lowercase letter, use only lowercase letters, numbers, and underscores",
            },
          ],
          code: "VALIDATION_ERROR",
        },
        400,
      );
    render(<AttributeDefinitions />);

    fireEvent.click(await screen.findByRole("button", { name: "Add Attribute" }));
    fireEvent.change(screen.getByLabelText("Internal Name"), { target: { value: "1st aid" } });
    fireEvent.change(screen.getByLabelText("Display Label"), { target: { value: "First aid" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Must start with lowercase letter");
  });
});
