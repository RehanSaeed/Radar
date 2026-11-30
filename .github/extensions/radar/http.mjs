async function readJsonBody(request, maxBytes) {
  let body = "";
  for await (const chunk of request) {
    body += String(chunk);
    if (Buffer.byteLength(body) > maxBytes)
      throw new Error("Request body is too large.");
  }
  return JSON.parse(body);
}
export {
  readJsonBody
};
