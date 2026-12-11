`define SAMPLE_WIDTH 8
`define SAMPLE_BUS   15:0

`include "sample_defs.vh"

module ansi_sample #(
  parameter WIDTH = 8
) (
  input  wire             clk,
  input  wire [WIDTH-1:0] data_in,
  output wire [WIDTH-1:0] data_out
);
  assign data_out = data_in;
endmodule

module nonansi_sample (clk, rst_n, state);
  input  clk;
  input  rst_n;
  output reg [2:0] state;
  always @(posedge clk) begin
    if (!rst_n) state <= 3'b0;
  end
endmodule

module top_sample;
  function [7:0] add;
    input [7:0] a;
    input [7:0] b;
    add = a + b;
  endfunction

  task do_sample;
    begin
      $display("sample");
    end
  endtask

  genvar i;
  generate
    for (i = 0; i < 2; i = i + 1) begin : gen_block
      wire [`SAMPLE_WIDTH'b0 placeholder] = 1'b0;
    end
  endgenerate
endmodule

interface bus_if;
  logic valid;
endinterface

class sample_driver;
  int count;
endclass

package sample_pkg;
  typedef enum logic { IDLE, BUSY } state_t;
endpackage