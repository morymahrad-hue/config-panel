#!/usr/bin/env bash
# آیا node داخل رانر به api.github.com دسترسی دارد؟
node -e '
fetch("https://api.github.com/rate_limit",{headers:{"User-Agent":"probe"}})
  .then(r=>console.log("api.github.com →",r.status))
  .catch(e=>console.log("ERR:",e.message,e.cause&&e.cause.message));
'
