import http from "http";

const postData = JSON.stringify({
  chatId: "chat_test_123",
  message: "Hello from test script"
});

const options = {
  hostname: "localhost",
  port: 5000,
  path: "/api/chat/admin/reply",
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(postData)
  }
};

const req = http.request(options, (res) => {
  let body = "";
  res.on("data", (chunk) => body += chunk);
  res.on("end", () => {
    console.log(`STATUS: ${res.statusCode}`);
    console.log(`BODY: ${body}`);
  });
});

req.on("error", (e) => {
  console.error(`PROBLEM WITH REQUEST: ${e.message}`);
});

req.write(postData);
req.end();
