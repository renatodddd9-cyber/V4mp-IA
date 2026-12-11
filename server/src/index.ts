import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import bcrypt from "bcryptjs";
import multer from "multer";
import path from "node:path";
import fs from "node:fs";
import { z } from "zod";
import { prisma } from "./db.js";
import { requireAuth, setSession } from "./auth.js";
import { listModels, streamChat } from "./llm/provider.js";

const app = express();
app.use(helmet());
app.use(cors({ origin: process.env.CLIENT_ORIGIN || "http://localhost:5173", credentials: true }));
app.use(express.json({ limit: "2mb" }));
app.use(cookieParser());
app.use(rateLimit({ windowMs: 60_000, limit: 100, standardHeaders: true, legacyHeaders: false }));

const registerSchema = z.object({ name:z.string().min(2).max(60), email:z.string().email().max(254), password:z.string().min(10).max(128) });
app.post("/api/auth/register", async (req,res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({error:"Confira nome, email e senha (mínimo de 10 caracteres)."});
  const {name,email,password} = parsed.data;
  try {
    const user = await prisma.user.create({data:{name,email:email.toLowerCase(),passwordHash:await bcrypt.hash(password,12)}});
    setSession(res,user.id);
    res.status(201).json({user:{id:user.id,name:user.name,email:user.email,role:user.role}});
  } catch { res.status(409).json({error:"Não foi possível criar a conta. O email pode já estar cadastrado."}); }
});
app.post("/api/auth/login", async (req,res) => {
  const parsed = z.object({email:z.string().email(),password:z.string().min(1)}).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({error:"Email ou senha inválidos."});
  const user = await prisma.user.findUnique({where:{email:parsed.data.email.toLowerCase()}});
  if (!user || !(await bcrypt.compare(parsed.data.password,user.passwordHash))) return res.status(401).json({error:"Email ou senha incorretos."});
  setSession(res,user.id); res.json({user:{id:user.id,name:user.name,email:user.email,role:user.role,defaultModel:user.defaultModel}});
});
app.post("/api/auth/logout", (_req,res) => { res.clearCookie("v4mp_session",{path:"/"}); res.json({ok:true}); });
app.get("/api/me", requireAuth, async (req,res) => {
  const user = await prisma.user.findUnique({where:{id:(req as any).userId},select:{id:true,name:true,email:true,role:true,defaultModel:true}});
  if (!user) return res.status(401).json({error:"Conta não encontrada."});
  res.json({user});
});
app.get("/api/models", requireAuth, async (_req,res) => {
  try { res.json({models:await listModels()}); }
  catch(e) { res.status(503).json({error:e instanceof Error?e.message:"Provedor indisponível."}); }
});
app.put("/api/preferences", requireAuth, async (req,res) => {
  const parsed = z.object({defaultModel:z.string().max(200).nullable()}).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({error:"Preferência inválida."});
  await prisma.user.update({where:{id:(req as any).userId},data:{defaultModel:parsed.data.defaultModel}});
  res.json({ok:true});
});
app.get("/api/conversations", requireAuth, async (req,res) => {
  const items = await prisma.conversation.findMany({where:{userId:(req as any).userId},orderBy:{updatedAt:"desc"},take:100,select:{id:true,title:true,updatedAt:true}});
  res.json({conversations:items});
});
app.post("/api/conversations", requireAuth, async (req,res) => {
  const title = typeof req.body?.title === "string" ? req.body.title.slice(0,100) : "Nova conversa";
  const item = await prisma.conversation.create({data:{userId:(req as any).userId,title}});
  res.status(201).json({conversation:item});
});
app.get("/api/conversations/:id", requireAuth, async (req,res) => {
  const item = await prisma.conversation.findFirst({where:{id:req.params.id,userId:(req as any).userId},include:{messages:{orderBy:{createdAt:"asc"}}}});
  if (!item) return res.status(404).json({error:"Conversa não encontrada."});
  res.json({conversation:item});
});
app.delete("/api/conversations/:id", requireAuth, async (req,res) => {
  const result = await prisma.conversation.deleteMany({where:{id:req.params.id,userId:(req as any).userId}});
  res.json({deleted:result.count===1});
});
app.patch("/api/conversations/:id", requireAuth, async (req,res) => {
  const title = z.string().min(1).max(100).safeParse(req.body?.title);
  if (!title.success) return res.status(400).json({error:"Título inválido."});
  const result = await prisma.conversation.updateMany({where:{id:req.params.id,userId:(req as any).userId},data:{title:title.data}});
  res.json({updated:result.count===1});
});
app.post("/api/chat", requireAuth, async (req,res) => {
  const parsed = z.object({conversationId:z.string(),model:z.string().min(1),message:z.string().min(1).max(50000)}).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({error:"Mensagem ou modelo inválido."});
  const {conversationId,model,message} = parsed.data;
  const conversation = await prisma.conversation.findFirst({where:{id:conversationId,userId:(req as any).userId}});
  if (!conversation) return res.status(404).json({error:"Conversa não encontrada."});
  await prisma.message.create({data:{conversationId,role:"user",content:message}});
  const history = await prisma.message.findMany({where:{conversationId},orderBy:{createdAt:"asc"},take:80});
  const controller = new AbortController();
  res.on("close",()=>{ if(!res.writableEnded) controller.abort(); });
  res.status(200).set({"Content-Type":"text/event-stream","Cache-Control":"no-cache, no-transform","Connection":"keep-alive","X-Accel-Buffering":"no"});
  let full = "";
  try {
    const body = await streamChat(model,history.map(m=>({role:m.role as "user"|"assistant",content:m.content})),controller.signal);
    const reader = body.getReader(); const decoder = new TextDecoder();
    while(true) {
      const {done,value}=await reader.read(); if(done) break;
      const chunk=decoder.decode(value,{stream:true});
      for (const line of chunk.split("\n")) {
        if (!line.startsWith("data:")) continue;
        const data=line.slice(5).trim(); if(data==="[DONE]") continue;
        try {
          const obj=JSON.parse(data); const token=obj.choices?.[0]?.delta?.content;
          if(typeof token==="string" && token) { full+=token; res.write(`data: ${JSON.stringify({token})}\n\n`); }
        } catch { /* ignora linhas parciais/keepalive do provedor */ }
      }
    }
    if(full) await prisma.message.create({data:{conversationId,role:"assistant",content:full,model}});
    res.write(`data: ${JSON.stringify({done:true,model})}\n\n`); res.end();
  } catch(e) {
    const msg=e instanceof Error?e.message:"Falha na geração.";
    res.write(`data: ${JSON.stringify({error:msg})}\n\n`); res.end();
  }
});

const uploadDir=path.resolve(process.env.UPLOAD_DIR||"./uploads");
fs.mkdirSync(uploadDir,{recursive:true});
const upload=multer({storage:multer.diskStorage({destination:uploadDir,filename:(_req,file,cb)=>cb(null,`${Date.now()}-${file.originalname.replace(/[^a-zA-Z0-9._-]/g,"_")}`)}),limits:{fileSize:Number(process.env.MAX_UPLOAD_MB||25)*1024*1024}});
app.post("/api/files",requireAuth,upload.single("file"),(req,res)=>{
  if(!req.file) return res.status(400).json({error:"Arquivo ausente."});
  res.status(201).json({file:{name:req.file.originalname,size:req.file.size,mimeType:req.file.mimetype,storedAs:req.file.filename}});
});
app.get("/api/admin/stats",requireAuth,async(req,res)=>{
  const user=await prisma.user.findUnique({where:{id:(req as any).userId},select:{role:true}});
  if(user?.role!=="ADMIN") return res.status(403).json({error:"Acesso restrito."});
  const [users,conversations,messages]=await Promise.all([prisma.user.count(),prisma.conversation.count(),prisma.message.count()]);
  res.json({users,conversations,messages});
});
app.get("/api/health",(_req,res)=>res.json({ok:true}));

// Em produção, o Express também entrega o frontend compilado.
const clientDist = path.resolve(process.cwd(), "client/dist");
app.use(express.static(clientDist));
app.get("*", (_req,res) => res.sendFile(path.join(clientDist, "index.html")));

app.listen(Number(process.env.PORT||3001),()=>console.log(`V4mp API ativa na porta ${process.env.PORT||3001}`));
