Feature: Parse error
  "Whne" is not a keyword: the parser stops at line 6, column 5.

  Scenario: Typo in a keyword
    Given I am signed in as "ada"
    Whne I add the todo "Buy milk"
    Then I should see "Buy milk"
