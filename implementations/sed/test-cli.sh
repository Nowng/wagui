#!/bin/bash
# Simple CLI test
echo "Testing CLI..."
echo -e "a\nb\nc\n" | node dist/cli.js "1p" > /tmp/test-output.txt 2>&1
cat /tmp/test-output.txt
