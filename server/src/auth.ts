import jwt from "jsonwebtoken";
import type { Request, Response, NextFunction } from "express";
const secret = () => {
  const value = process.env.JWT_SECRET;
  if (!value || value.length < 32) throw new Error("JWT_SECRET deve ter pelo menos 32 caracteres.");
  return value;
};
export function setSession(res: Response, userId: string) {
  const token = jwt.sign({ sub: userId }, secret(), { expiresIn: "7d" });
  res.cookie("v4mp_session", token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", maxAge: 7*24*60*60*1000, path: "/" });
}
export function requireAuth(req: Request, res: Response, next: NextFunction) {
  try {
    const token = req.cookies?.v4mp_session;
    if (!token) return res.status(401).json({ error: "Faça login para continuar." });
    const decoded = jwt.verify(token, secret()) as jwt.JwtPayload;
    (req as any).userId = decoded.sub;
    next();
  } catch { return res.status(401).json({ error: "Sessão inválida ou expirada." }); }
}
export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if ((req as any).role !== "ADMIN") return res.status(403).json({ error: "Acesso restrito." });
  next();
}
