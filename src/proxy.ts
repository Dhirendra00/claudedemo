import { NextResponse, type NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { isAdmin } from "@/lib/roles";

// Early redirect for /admin only. Not a security boundary: every admin page and Server Action calls requireAdmin().
export async function proxy(request: NextRequest) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) {
    const signIn = new URL("/sign-in", request.url);
    signIn.searchParams.set("redirect", request.nextUrl.pathname + request.nextUrl.search);
    return NextResponse.redirect(signIn);
  }
  if (!isAdmin(session.user.role)) return NextResponse.redirect(new URL("/", request.url));
  return NextResponse.next();
}

export const config = {
  matcher: ["/admin/:path*"],
};
