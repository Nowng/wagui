; Perl captures — field-anchored single-token nodes (name-line digest anchoring,
; verilog precedent). Verified against tree-sitter-perl 2.1.2 live CST 2026-12-11.
(subroutine_declaration_statement name: (bareword) @fn)
(package_statement name: (package) @package)
(use_statement module: (package) @include)
(class_statement) @class
