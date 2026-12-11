#!/usr/bin/perl
use strict;
use warnings;
use POSIX qw(strftime);

package Bio::Seq;

our $VERSION = "1.0";

sub new {
    my ($class) = @_;
    return bless {}, $class;
}

sub read_label {
    my ($self) = @_;
    return $self->{label};
}

sub format_time {
    my @t = localtime();
    return strftime("%Y-%m-%d", @t);
}

1;
