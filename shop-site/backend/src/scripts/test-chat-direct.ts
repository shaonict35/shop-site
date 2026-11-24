import chatRouter from "../routes/chat";
import { Request, Response } from "express";

async function testReply() {
  const req: any = {
    body: {
      chatId: "chat_test_123",
      message: "Test reply from Admin"
    },
    user: {
      id: "admin-1",
      email: "admin@glowgoodly.com",
      role: "SuperAdmin"
    },
    app: {
      get: (k: string) => null
    }
  };

  let statusCode = 200;
  let jsonResult: any = null;

  const res: any = {
    status: (code: number) => {
      statusCode = code;
      return res;
    },
    json: (data: any) => {
      jsonResult = data;
      return res;
    }
  };

  // Find the reply route handler from chatRouter
  const routeLayer = (chatRouter as any).stack.find((l: any) => l.route && l.route.path === "/chat/admin/reply");
  if (!routeLayer) {
    console.error("Route /chat/admin/reply NOT FOUND in chatRouter!");
    return;
  }

  // The actual handler is the last item in routeLayer.route.stack
  const handlers = routeLayer.route.stack.map((s: any) => s.handle);
  const mainHandler = handlers[handlers.length - 1];

  await mainHandler(req, res);

  console.log(`STATUS CODE: ${statusCode}`);
  console.log("JSON RESULT:", jsonResult);
}

testReply().catch(console.error);
