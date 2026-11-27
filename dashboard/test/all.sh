#!/bin/sh
# Spustí všetky testy prehľadu; nenulový návratový kód pri chybe.
cd "$(dirname "$0")/../.." && node dashboard/test/calcs.test.mjs && node dashboard/test/render.test.mjs
