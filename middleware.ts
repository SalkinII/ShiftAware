import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { parseSession } from "@/lib/auth/session-token";
import { landingPath } from "@/lib/auth/landing";

function isPublicRoute(pathname: string): boolean {
  return (
    pathname === "/login" ||
    pathname === "/api/auth/login" ||
    pathname === "/api/health" ||
    pathname.startsWith("/_next") ||
    pathname.startsWith("/api/auth")
  );
}

function isApiRoute(pathname: string): boolean {
  return pathname.startsWith("/api/");
}

function isAdminRoute(pathname: string): boolean {
  return pathname.startsWith("/admin");
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const session = await parseSession(request.cookies.get("session")?.value);

  if (isPublicRoute(pathname)) {
    if (session && pathname === "/login") {
      return NextResponse.redirect(new URL(landingPath(session.grants), request.url));
    }
    return NextResponse.next();
  }

  if (!session) {
    if (isApiRoute(pathname)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("from", pathname);
    return NextResponse.redirect(loginUrl);
  }

  // Only an admin grant (trade, festival or global) reaches /admin/*
  const hasAdminGrant = session.grants.some((grant) => grant.role !== "member");
  if (isAdminRoute(pathname) && !hasAdminGrant) {
    return NextResponse.redirect(new URL("/app/calendar", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
