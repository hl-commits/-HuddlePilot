import { NextResponse } from "next/server";
import { createDefaultSettings, mutateStore, readStore } from "@/lib/store";
import type { Employee, EmployeeRole } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  const store = readStore();
  return NextResponse.json({ employees: store.employees });
}

export async function POST(request: Request) {
  const body = await request.json();
  const name = String(body.name || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  const jobTitle = String(body.jobTitle || "Team Member").trim();
  const role: EmployeeRole = ["employee", "team_lead", "manager"].includes(body.role)
    ? body.role
    : "employee";

  if (!name || !email || !email.includes("@")) {
    return NextResponse.json(
      { error: "Valid employee name and email are required." },
      { status: 400 }
    );
  }

  const aliases = Array.isArray(body.speakerAliases)
    ? body.speakerAliases.map((s: unknown) => String(s).trim()).filter(Boolean)
    : String(body.speakerAliases || name.split(" ")[0])
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || "")
    .join("");

  const created = mutateStore((store) => {
    if (store.employees.some((e) => e.email.toLowerCase() === email)) {
      return null;
    }
    const emp: Employee = {
      id: `emp-${Date.now()}`,
      name,
      email,
      role,
      jobTitle,
      speakerAliases: aliases,
      avatarInitials: initials || "HP",
    };
    store.employees.push(emp);
    store.settings[emp.id] = createDefaultSettings(emp.id);
    return emp;
  });

  if (!created) {
    return NextResponse.json(
      { error: "An employee with this email already exists." },
      { status: 409 }
    );
  }

  return NextResponse.json({ employee: created }, { status: 201 });
}

export async function PATCH(request: Request) {
  const body = await request.json();
  const id = String(body.id || "");
  if (!id) {
    return NextResponse.json({ error: "Employee id is required." }, { status: 400 });
  }

  const updated = mutateStore((store) => {
    const emp = store.employees.find((e) => e.id === id);
    if (!emp) return null;
    if (typeof body.name === "string" && body.name.trim()) {
      emp.name = body.name.trim();
      emp.avatarInitials = emp.name
        .split(/\s+/)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() || "")
        .join("");
    }
    if (typeof body.email === "string" && body.email.includes("@")) {
      emp.email = body.email.trim().toLowerCase();
    }
    if (typeof body.jobTitle === "string" && body.jobTitle.trim()) {
      emp.jobTitle = body.jobTitle.trim();
    }
    if (["employee", "team_lead", "manager"].includes(body.role)) {
      emp.role = body.role;
    }
    if (Array.isArray(body.speakerAliases)) {
      emp.speakerAliases = body.speakerAliases.map((s: unknown) => String(s).trim()).filter(Boolean);
    } else if (typeof body.speakerAliases === "string") {
      emp.speakerAliases = body.speakerAliases
        .split(",")
        .map((s: string) => s.trim())
        .filter(Boolean);
    }
    return emp;
  });

  if (!updated) {
    return NextResponse.json({ error: "Employee not found." }, { status: 404 });
  }
  return NextResponse.json({ employee: updated });
}
