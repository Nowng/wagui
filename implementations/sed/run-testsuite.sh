#!/bin/bash
# Simple test runner for GNU sed testsuite
# Usage: ./run-testsuite.sh [test-name]

set -e

TESTSUITE_DIR="/mnt/md0/raid0_home/sensei/works/wagui/spike/targets/sed/testsuite"
OURS_SED="/mnt/md0/raid0_home/sensei/works/wagui/implementations/sed"
BUILD_DIR=$(mktemp -d)

cleanup() {
    rm -rf "$BUILD_DIR"
}
trap cleanup EXIT

# Create a wrapper for our sed implementation
cat > "$BUILD_DIR/sed" << 'EOF'
#!/bin/bash
cd "/mnt/md0/raid0_home/sensei/works/wagui/implementations/sed"
exec npx tsx src/cli.ts "$@"
EOF
chmod +x "$BUILD_DIR/sed"

# Copy the sed binary to a location that tests can find
mkdir -p "$BUILD_DIR/sed"
cp "$BUILD_DIR/sed" "$BUILD_DIR/sed/sed"

export PATH="$BUILD_DIR:$PATH"

cd "$TESTSUITE_DIR"

if [ -n "$1" ]; then
    # Run specific test
    TESTS="$1.sh"
else
    # Run all tests
    TESTS=$(ls *.sh | grep -v init.sh | sed 's/\.sh$//')
fi

echo "Running GNU sed testsuite against our implementation..."
echo "Test suite directory: $TESTSUITE_DIR"
echo "Our sed: $OURS_SED"
echo ""

# Run tests
PASSED=0
FAILED=0
SKIPPED=0

for test in $TESTS; do
    echo -n "Running $test... "
    
    # Run the test
    if ./"$test" > /dev/null 2>&1; then
        echo "PASS"
        PASSED=$((PASSED + 1))
    else
        exit_code=$?
        if [ $exit_code -eq 77 ]; then
            echo "SKIP"
            SKIPPED=$((SKIPPED + 1))
        else
            echo "FAIL (exit $exit_code)"
            FAILED=$((FAILED + 1))
        fi
    fi
done

echo ""
echo "===================================="
echo "RESULTS"
echo "===================================="
echo "TOTAL:  $((PASSED + FAILED + SKIPPED))"
echo "PASS:   $PASSED"
echo "SKIP:   $SKIPPED"
echo "FAIL:   $FAILED"
echo "===================================="

if [ $FAILED -gt 0 ]; then
    exit 1
fi