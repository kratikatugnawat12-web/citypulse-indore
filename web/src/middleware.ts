import { jwtVerify } from "jose";
import { NextResponse, type NextRequest } from "next/server";

const ACCESS_COOKIE = "cp_access";

type Role = "citizen" | "field_officer" | "admin";

interface SessionClaims {
  sub: string;
  role: Role;
  typ: string;
}

const PROTECTED_PREFIXES = ["/report", "/my-reports", "/officer", "/admin"];
const AUTH_ONLY_GUEST_PATHS = ["/login", "/signup"];

async function readSession(request: NextRequest): Promise<SessionClaims | null> {
  const token = request.cookies.get(ACCESS_COOKIE)?.value;
  const secret = process.env.JWT_SECRET;
  if (!token || !secret) return null;
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secret), {
      algorithms: ["HS256"],
    });
    if (payload.typ !== "access" || typeof payload.sub !== "string") return null;
    const role = payload.role;
    if (role !== "citizen" && role !== "field_officer" && role !== "admin") return null;
    return { sub: payload.sub, role, typ: payload.typ };
  } catch {
    return null;
  }
}

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  const isProtected = PROTECTED_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  );
  const isGuestAuthPage = AUTH_ONLY_GUEST_PATHS.includes(pathname);

  if (!isProtected && !isGuestAuthPage) {
    return NextResponse.next();
  }

  const session = await readSession(request);

  if (isProtected) {
    if (!session) {
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("next", `${pathname}${search}`);
      return NextResponse.redirect(loginUrl);
    }

    if (
      (pathname === "/officer" || pathname.startsWith("/officer/")) &&
      session.role !== "field_officer" &&
      session.role !== "admin"
    ) {
      return NextResponse.redirect(new URL("/?denied=officer", request.url));
    }

    if (
      (pathname === "/admin" || pathname.startsWith("/admin/")) &&
      session.role !== "admin"
    ) {
      return NextResponse.redirect(new URL("/?denied=admin", request.url));
    }
  }

  if (isGuestAuthPage && session) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/report/:path*",
    "/my-reports/:path*",
    "/officer/:path*",
    "/admin/:path*",
    "/login",
    "/signup",
  ],
};
