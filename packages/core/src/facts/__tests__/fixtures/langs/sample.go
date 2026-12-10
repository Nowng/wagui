package main

import "fmt"

func add(a int, b int) int {
	return a + b
}

type Counter struct {
	n int
}

func (c *Counter) Increment() {
	c.n++
	fmt.Println(c.n)
}