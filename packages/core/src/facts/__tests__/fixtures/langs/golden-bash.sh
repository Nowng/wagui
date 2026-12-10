#!/bin/bash
# Golden-master fixture for Bash language testing

# Function with parameters
process_data() {
    local input_file=$1
    local output_file=$2
    
    if [ -f "$input_file" ]; then
        cat "$input_file" > "$output_file"
        echo "Processed $input_file"
    else
        echo "Error: File not found" >&2
        return 1
    fi
}

# Simple function
log_message() {
    echo "[$(date)] $1"
}

# Function with default parameter
greet() {
    local name=${1:-"World"}
    echo "Hello, $name!"
}