; modules — ANSI and non-ANSI styles
(module_declaration (module_ansi_header (simple_identifier) @mod))
(module_declaration (module_nonansi_header (simple_identifier) @mod))

; functions and tasks (both map to kind "function")
(function_declaration (function_body_declaration (simple_identifier) @fn))
(task_declaration (task_body_declaration (simple_identifier) @fn))

; macros and includes
(text_macro_definition (text_macro_name (simple_identifier) @macro))
(include_compiler_directive) @include

; SV containers (all map to kind "block")
(interface_declaration (interface_ansi_header (simple_identifier) @interface))
(class_declaration name: (simple_identifier) @class)
(package_declaration (simple_identifier) @class)