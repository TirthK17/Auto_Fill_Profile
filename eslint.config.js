const globals=require("globals");
module.exports=[{
  languageOptions:{globals:{...globals.browser,...globals.node,...globals.worker}},
  rules:{"no-undef":"error","no-unused-vars":["error",{argsIgnorePattern:"^_",caughtErrors:"none"}]}
}];
