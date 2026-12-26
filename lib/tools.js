const fn = (name, description, properties = {}, required = Object.keys(properties)) => ({
  type: "function",
  function: { name, description, parameters: { type: "object", properties, required } },
});
const str = (description) => ({ type: "string", description });

// The browser runs these tools. Ones that send data out or change saved data need user approval.
export const TOOLS = [
  fn("search_documents", "Search the user's uploaded documents.", { query: str("What to look for") }),
  fn("search_memories", "Search facts the user asked FlashMind to remember.", { query: str("What to look for") }),
  fn("calculate", "Evaluate arithmetic using + - * / % ^ and parentheses.", { expression: str("e.g. (12+8)*3") }),
  fn("current_time", "Get the user's current date and time."),
  fn("web_search", "Search the web. Needs user approval.", { query: str("Search query") }),
  fn("save_memory", "Save a fact about the user for later. Needs user approval.", { text: str("The fact") }),
  fn("save_report", "Save a Markdown report. Needs user approval.", { title: str("Title"), markdown: str("Report body") }),
];
